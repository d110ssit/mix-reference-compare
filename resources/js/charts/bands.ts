import { signed } from '../format';

// analysis/analyze.pyのBANDSと、同じ順番に並べる
export const BANDS: { name: string; low: number; high: number }[] = [
    { name: 'サブ', low: 20, high: 60 },
    { name: '低域', low: 60, high: 150 },
    { name: '低中域', low: 150, high: 400 },
    { name: '中域', low: 400, high: 1000 },
    { name: '中高域', low: 1000, high: 3000 },
    { name: '高域', low: 3000, high: 6000 },
    { name: 'プレゼンス', low: 6000, high: 10000 },
    { name: '空気感', low: 10000, high: 20000 },
];

const NOTABLE_DB = 1.5;

/** 表示と食い違わないよう、同じ桁に丸めてから判定する */
export function isNotable(diff: number): boolean {
    return Math.abs(Number(signed(diff))) >= NOTABLE_DB;
}

/** いちばん多い帯域と、いちばん少ない帯域を1文にする */
export function summarize(diffs: number[]): string {
    const most = diffs.indexOf(Math.max(...diffs));
    const least = diffs.indexOf(Math.min(...diffs));
    const more = diffs[most] > 0 && isNotable(diffs[most]);
    const less = diffs[least] < 0 && isNotable(diffs[least]);
    const size = (band: number) => `${Math.abs(diffs[band]).toFixed(1)}dB`;

    if (more && less) {
        return `${BANDS[most].name}が${size(most)}多く、${BANDS[least].name}が${size(least)}少ない。`;
    }

    if (more) {
        return `${BANDS[most].name}が、お手本のMIXより${size(most)}多い。`;
    }

    return less
        ? `${BANDS[least].name}が、お手本のMIXより${size(least)}少ない。`
        : '帯域のバランスは、お手本のMIXとほぼ同じ。';
}
