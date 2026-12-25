/** 周波数カーブと8帯域で、横の位置をそろえるための共通の計算 */

const MIN_HZ = 20;

// 20Hzから20kHzまで(1000倍)を、対数で並べる
export function ratioOfFreq(freq: number): number {
    return Math.log10(freq / MIN_HZ) / 3;
}

export function freqAtRatio(ratio: number): number {
    return MIN_HZ * 1000 ** ratio;
}

export function freqLabel(freq: number): string {
    return freq >= 1000 ? `${Number((freq / 1000).toFixed(1))}k` : `${Math.round(freq)}`;
}
