import { freqAtRatio } from '../charts/frequencyAxis';

export const SPECTRUM_FFT_SIZE = 8192;
const SPECTRUM_POINTS = 160;

// 解析側のFFTの1目盛り。目盛りの幅が違うと、1つあたりの大きさも変わるため、合わせるのに使う
const REFERENCE_BIN_HZ = 48000 / 16384;
// ブラウザ(Blackman窓)と解析側(Hann窓)の、大きさの決め方の違いを直す
// 0.3046はBlackman窓の2乗の平均。6はHann窓の2乗の平均0.375に、解析側でかける4 / 0.5²をかけた値
const WINDOW_GAIN = 6 / 0.3046;

/**
 * 今の音を、周波数カーブ(analyze.pyのsmooth_curve)と同じ見せ方にする
 *
 * @param channels 左右それぞれの、AnalyserNodeが出すdB
 */
export function toCurve(channels: Float32Array[], sampleRate: number): number[] {
    const bins = channels[0].length;
    const binHz = sampleRate / SPECTRUM_FFT_SIZE;
    const scale = (WINDOW_GAIN * REFERENCE_BIN_HZ) / binHz / channels.length;
    const power = new Float64Array(bins);
    const cumulative = new Float64Array(bins + 1);

    for (let i = 0; i < bins; i++) {
        // 直流は音ではないので除く
        for (const channel of i === 0 ? [] : channels) {
            power[i] += 10 ** (channel[i] / 10) * scale;
        }

        cumulative[i + 1] = cumulative[i] + power[i];
    }

    const areaUntil = (position: number): number => {
        const clipped = Math.max(0, Math.min(bins - 1e-6, position + 0.5));
        const index = Math.floor(clipped);

        return cumulative[index] + power[index] * (clipped - index);
    };

    return Array.from({ length: SPECTRUM_POINTS }, (_, i) => {
        const freq = freqAtRatio(i / (SPECTRUM_POINTS - 1));
        const low = (freq * 2 ** (-1 / 12)) / binHz;
        const high = (freq * 2 ** (1 / 12)) / binHz;
        const average = (areaUntil(high) - areaUntil(low)) / (high - low);

        return 10 * Math.log10(average + 1e-20) + 4.5 * Math.log2(freq / 1000);
    });
}
