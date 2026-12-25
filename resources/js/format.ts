/** 差は、どちらが大きいか分かるように+も付ける */
export function signed(value: number, digits = 1): string {
    const text = value.toFixed(digits);

    // -0.04が「-0.0」にならないようにする
    if (Number(text) === 0) {
        return (0).toFixed(digits);
    }

    return value > 0 ? `+${text}` : text;
}
