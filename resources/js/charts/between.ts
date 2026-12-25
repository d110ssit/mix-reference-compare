export interface Point {
    x: number;
    y: number;
}

/** 2本の線の間を、どちらが上にあるかで分けたSVGのパス。同じxの点を並べて渡す */
export function fillBetween(a: Point[], b: Point[]): { aAbove: string; bAbove: string } {
    const paths = { aAbove: '', bAbove: '' };
    let upper: Point[] = [];
    let lower: Point[] = [];
    let side = 0;

    const close = (): void => {
        if (side !== 0 && upper.length > 1) {
            const outline = [...upper, ...lower.reverse()].map(({ x, y }) => `${x.toFixed(1)},${y.toFixed(1)}`);
            paths[side > 0 ? 'aAbove' : 'bAbove'] += `M${outline.join('L')}Z`;
        }
    };

    a.forEach((point, i) => {
        // 画面の座標は、上ほど小さい
        const gap = b[i].y - point.y;
        const now = Math.sign(gap);

        if (now !== 0 && side !== 0 && now !== side) {
            const before = b[i - 1].y - a[i - 1].y;
            const ratio = before / (before - gap);
            const crossing = {
                x: a[i - 1].x + (point.x - a[i - 1].x) * ratio,
                y: a[i - 1].y + (point.y - a[i - 1].y) * ratio,
            };
            upper.push(crossing);
            lower.push(crossing);
            close();
            upper = [crossing];
            lower = [crossing];
        }

        side = now || side;
        upper.push(point);
        lower.push(b[i]);
    });
    close();

    return paths;
}
