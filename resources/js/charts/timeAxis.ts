const STEPS = [
    0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600,
];

interface Tick {
    time: number;
    label: string;
}

function label(seconds: number, digits: number): string {
    // 59.9996秒が「0:60」にならないよう、先に丸める
    const scale = 10 ** digits;
    const total = Math.round(Math.abs(seconds) * scale);
    const minutes = Math.floor(total / scale / 60);
    const rest = ((total - minutes * 60 * scale) / scale).toFixed(digits);

    return `${seconds < 0 && total > 0 ? '-' : ''}${minutes}:${rest.padStart(digits > 0 ? digits + 3 : 2, '0')}`;
}

/** 文字が重ならない、きりのよい間隔の目盛り */
export function timeTicks(start: number, length: number, width: number, spacing: number): Tick[] {
    if (width <= 0) {
        return [];
    }

    const minStep = (length / width) * spacing;
    const step = STEPS.find((candidate) => candidate >= minStep) ?? STEPS[STEPS.length - 1];
    const digits = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
    const first = Math.ceil(start / step - 1e-9);
    const count = Math.floor((start + length) / step + 1e-9) - first + 1;

    return Array.from({ length: Math.max(0, count) }, (_, i) => {
        const time = (first + i) * step;

        return { time, label: label(time, digits) };
    });
}
