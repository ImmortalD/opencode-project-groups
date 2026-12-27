// 输入框内省略 #，传给宿主及写入配置时始终使用完整的六位 HEX。
export function valid(hex: unknown): hex is string {
    return typeof hex === 'string' && /^#[0-9a-f]{6}$/i.test(hex)
}
const clamp = (x: number) => Math.max(0, Math.min(1, x))
const encode = (rgb: number[]) => '#' + rgb.map((x) => Math.round(x).toString(16).padStart(2, '0')).join('')
const decode = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
function rgb(h: number, s: number, v: number) {
    return [5, 3, 1].map((n) => {
        const k = (n + 6 * h) % 6
        return 255 * v * (1 - s * clamp(Math.min(k, 4 - k)))
    })
}

// 按 sRGB 相对亮度选择自定义徽标的前景色。
export function luminance(hex: string) {
    return decode(hex).reduce((sum, channel, index) => {
        const x = channel / 255
        return (
            sum + [0.2126, 0.7152, 0.0722][index] * (x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4))
        )
    }, 0)
}
export { clamp, encode, decode, rgb }
