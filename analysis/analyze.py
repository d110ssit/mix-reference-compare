"""48kHzステレオのWAVを解析し、結果をJSONで出力する(Laravelから呼び出す)

自作のC#版と結果をそろえるため、細かい計算のしかたも合わせている。
"""

import json
import math
import sys

import numpy as np
import soundfile as sf
from scipy.signal import lfilter

SAMPLE_RATE = 48000
FFT_SIZE = 16384
HALF = FFT_SIZE // 2
BIN_HZ = SAMPLE_RATE / FFT_SIZE
BLOCK = 4800  # 100ミリ秒
MAX_FRAMES = 1800  # 長い曲で計算が増えすぎないよう、間隔を広げてこの回数に収める
TARGET_LUFS = -14
CURVE_POINTS = 480
WAVEFORM_POINTS = 1000
BANDS = [(20, 60), (60, 150), (150, 400), (400, 1000), (1000, 3000), (3000, 6000), (6000, 10000), (10000, 20000)]

# Laravel側で、利用者に見せる理由を選ぶために使う
EXIT_TOO_SHORT = 10
EXIT_SILENT = 11


def block_energy(samples):
    """人の聞こえ方に合わせるフィルターを通し、100ミリ秒ごとのエネルギーを出す(ITU-R BS.1770)"""
    count = len(samples) // BLOCK
    energy = np.zeros(count)

    for channel in samples.T:
        x = channel[:count * BLOCK].astype(np.float64)
        # 係数は、規格で決まっている48kHz用の値
        x = lfilter([1.53512485958697, -2.69169618940638, 1.19839281085285],
                    [1, -1.69065929318241, 0.73248077421585], x)
        x = lfilter([1, -2, 1], [1, -1.99004745483398, 0.99007225036621], x)
        energy += (x * x).reshape(count, BLOCK).sum(axis=1)

    return energy


def to_lufs(power):
    # -0.691は、フィルターで上がる分を打ち消す規格の値
    # 無音のlog10(0)は-infになればよく、警告はいらない
    with np.errstate(divide="ignore"):
        return -0.691 + 10 * np.log10(power)


def moving_power(energy, blocks):
    if len(energy) < blocks:
        return np.zeros(0)

    return np.lib.stride_tricks.sliding_window_view(energy, blocks).sum(axis=1) / (blocks * BLOCK)


def integrated_loudness(energy):
    # 400ミリ秒ごとに測り、-70 LUFS以下と、平均より10LU以上小さい所を除く(ITU-R BS.1770)
    power = moving_power(energy, 4)
    power = power[to_lufs(power) > -70]

    if len(power) == 0:
        return -math.inf

    return float(to_lufs(power[to_lufs(power) > to_lufs(power.mean()) - 10].mean()))


def loudness_range(energy):
    # 3秒ごとに測り、平均より20LU以上小さい所を除いて、下から10%と95%の差を取る(EBU Tech 3342)
    power = moving_power(energy, 30)
    power = power[to_lufs(power) > -70]

    if len(power) < 3:
        return None

    levels = to_lufs(power)
    levels = np.sort(levels[levels > to_lufs(power.mean()) - 20])

    if len(levels) < 3:
        return None

    last = len(levels) - 1

    return float(levels[math.floor(last * 0.95)] - levels[math.floor(last * 0.1)])


def oversampling_filters():
    filters = []

    for phase in (1, 2, 3):
        x = phase / 4 - (np.arange(16) - 7)
        u = (x + 8) / 16
        window = 0.42 - 0.5 * np.cos(2 * np.pi * u) + 0.08 * np.cos(4 * np.pi * u)
        taps = np.sinc(x) * window
        filters.append(taps / taps.sum())

    return filters


def true_peak(x):
    """サンプルの間にある山も拾うため、4倍に細かくして最大値を探す"""
    level = np.abs(x)
    peak = float(level.max())
    # 計算を減らすため、大きい音の近くだけを調べる
    near_peak = level >= 0.6 * peak
    near_peak[:-1] |= near_peak[1:].copy()
    positions = np.flatnonzero(near_peak)
    positions = positions[(positions >= 7) & (positions < len(x) - 9)]
    filters = np.array(oversampling_filters()).T

    # 一度に計算すると、長い曲でメモリを使いすぎるため
    for start in range(0, len(positions), 100_000):
        index = positions[start:start + 100_000, None] + np.arange(-7, 9)
        peak = max(peak, float(np.abs(x[index].astype(np.float64) @ filters).max()))

    return peak


def average_spectrum(samples, gain):
    length = len(samples)
    hop = FFT_SIZE // 4
    frames = max(1, (length - FFT_SIZE) // hop + 1)

    if frames > MAX_FRAMES:
        hop = (length - FFT_SIZE) // (MAX_FRAMES - 1)
        frames = MAX_FRAMES

    window = 0.5 - 0.5 * np.cos(2 * np.pi * np.arange(FFT_SIZE) / FFT_SIZE)
    total = np.zeros(HALF)
    used = 0

    for frame in range(frames):
        part = samples[frame * hop:frame * hop + FFT_SIZE].astype(np.float64)

        if len(part) < FFT_SIZE:
            part = np.pad(part, ((0, FFT_SIZE - len(part)), (0, 0)))

        # 静かな部分を入れると、平均が下がってしまう
        if (part * part).sum() / (2 * FFT_SIZE) < 1e-7:
            continue

        spectrum = np.fft.rfft(part * window[:, None], axis=0)[:HALF]
        total += (np.abs(spectrum) ** 2).sum(axis=1) / 2
        used += 1

    total[0] = 0

    return total * (4 * gain / (window.sum() ** 2 * used)) if used else total


def smooth_curve(power):
    """1/6オクターブの幅でならし、見やすいように1オクターブ4.5dBの傾きを足す"""
    cumulative = np.concatenate(([0], np.cumsum(power)))

    def area_until(position):
        position = np.clip(position + 0.5, 0, HALF - 1e-9)
        index = np.floor(position).astype(int)

        return cumulative[index] + power[index] * (position - index)

    freqs = 20 * 1000 ** (np.arange(CURVE_POINTS) / (CURVE_POINTS - 1))
    low = freqs * 2 ** (-1 / 12) / BIN_HZ
    high = freqs * 2 ** (1 / 12) / BIN_HZ
    average = (area_until(high) - area_until(low)) / (high - low)

    return 10 * np.log10(average + 1e-20) + 4.5 * np.log2(freqs / 1000)


def band_level(power, low_hz, high_hz):
    low, high = low_hz / BIN_HZ, high_hz / BIN_HZ
    bins = np.arange(max(1, math.floor(low)), min(HALF - 1, math.ceil(high)) + 1)
    overlap = np.minimum(bins + 0.5, high) - np.maximum(bins - 0.5, low)

    return 10 * math.log10(float((power[bins] * np.maximum(overlap, 0)).sum()) + 1e-20)


def stereo_image(samples):
    # 自作のC#版と結果をそろえるため、1つおきに計算する
    left, right = samples[::2].astype(np.float64).T
    energy = float(left @ left) * float(right @ right)
    mid, side = left + right, left - right
    mid_energy = float(mid @ mid)
    correlation = float(left @ right) / math.sqrt(energy) if energy > 0 else 0.0
    width = 10 * math.log10(float(side @ side) / mid_energy + 1e-12) if mid_energy > 0 else -99.0

    return correlation, width


def waveform(samples):
    level = np.abs(samples).max(axis=1)
    starts = np.arange(WAVEFORM_POINTS) * len(level) // WAVEFORM_POINTS

    return np.maximum.reduceat(level, starts)


def analyze(samples):
    energy = block_energy(samples)
    lufs = integrated_loudness(energy)

    if math.isinf(lufs):
        return None

    peak_db = 20 * math.log10(max(true_peak(samples[:, 0]), true_peak(samples[:, 1]), 1e-9))
    power = average_spectrum(samples, 10 ** ((TARGET_LUFS - lufs) / 10))
    correlation, width = stereo_image(samples)

    return {
        "lufs": lufs,
        "true_peak": peak_db,
        "plr": peak_db - lufs,
        "lra": loudness_range(energy),
        "correlation": correlation,
        "width": width,
        "curve": smooth_curve(power).tolist(),
        "bands": [band_level(power, low, high) for low, high in BANDS],
        "waveform": waveform(samples).tolist(),
    }


def rounded(value):
    if isinstance(value, list):
        return [rounded(item) for item in value]

    return None if value is None else round(value, 3)


def main():
    samples, sample_rate = sf.read(sys.argv[1], dtype="float32", always_2d=True)

    if sample_rate != SAMPLE_RATE or samples.shape[1] != 2:
        raise ValueError("48kHzステレオのWAVを渡してください")

    if len(samples) < SAMPLE_RATE // 2:
        sys.exit(EXIT_TOO_SHORT)

    result = analyze(samples)

    if result is None:
        sys.exit(EXIT_SILENT)

    # NaNはJSONとして正しくないため、混ざったら失敗させる
    print(json.dumps({key: rounded(value) for key, value in result.items()}, allow_nan=False))


if __name__ == "__main__":
    main()
