const BLOCK = 256;

/** ある区間の、いちばん下といちばん上の値 */
export type Range = [low: number, high: number];

export interface Waveform {
    /** 曲の中の区間(秒)の範囲。曲の外ならnull */
    range: (from: number, to: number) => Range | null;
}

function widen(range: Range, low: number, high: number): void {
    range[0] = Math.min(range[0], low);
    range[1] = Math.max(range[1], high);
}

/** 広い区間でも速く描けるよう、256サンプルごとの範囲を先に求めておく */
export function createWaveform(buffer: AudioBuffer): Waveform {
    // 左右を足すと、逆位相の音が消えて見えるため、両方の範囲を合わせる
    const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
    const blocks = Math.ceil(buffer.length / BLOCK);
    const lows = new Float32Array(blocks);
    const highs = new Float32Array(blocks);

    for (const samples of channels) {
        for (let block = 0; block < blocks; block++) {
            const end = Math.min((block + 1) * BLOCK, samples.length);
            let low = lows[block];
            let high = highs[block];

            for (let i = block * BLOCK; i < end; i++) {
                const value = samples[i];
                if (value < low) low = value;
                if (value > high) high = value;
            }

            lows[block] = low;
            highs[block] = high;
        }
    }

    function range(from: number, to: number): Range | null {
        const first = Math.max(0, Math.floor(from * buffer.sampleRate));
        const end = Math.min(buffer.length, Math.max(first + 1, Math.floor(to * buffer.sampleRate)));

        if (to <= 0 || first >= end) {
            return null;
        }

        const result: Range = [Infinity, -Infinity];

        if (end - first >= BLOCK * 2) {
            for (let block = Math.floor(first / BLOCK); block < Math.ceil(end / BLOCK); block++) {
                widen(result, lows[block], highs[block]);
            }
        } else {
            for (const samples of channels) {
                for (let i = first; i < end; i++) {
                    widen(result, samples[i], samples[i]);
                }
            }
        }

        return result;
    }

    return { range };
}
