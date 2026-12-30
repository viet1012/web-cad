type Values = Record<string, number>

const DEG = Math.PI / 180
const FUNCTIONS: Record<string, (...v: number[]) => number> = {
  sqrt: Math.sqrt, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil, exp: Math.exp, ln: Math.log, log: Math.log10, min: Math.min, max: Math.max,
  sin: v => Math.sin(v * DEG), cos: v => Math.cos(v * DEG), tan: v => Math.tan(v * DEG), asin: v => Math.asin(v) / DEG, acos: v => Math.acos(v) / DEG, atan: v => Math.atan(v) / DEG
}

/** Máy tính trên dòng lệnh: + - * / ^, ngoặc, pi, sqrt, sin(30)… Góc tính bằng độ. Không dùng eval. */
export function calculate(text: string, values: Values = {}): number {
  const vars: Values = { pi: Math.PI, ...values }
  const tokens = text.toLowerCase().match(/(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?|[a-z_]\w*|\S/g) ?? []
  let at = 0
  const take = (...options: string[]) => (options.includes(tokens[at]) ? tokens[at++] : undefined)
  const fail = (why: string): never => {
    throw new Error(why)
  }
  const close = () => take(')') ?? fail('Missing )')
  const atom = (): number => {
    const t = tokens[at++] ?? fail('The expression is not complete')
    if (/^[\d.]/.test(t)) return Number(t)
    if (t === '(') {
      const v = sum()
      close()
      return v
    }
    if (Object.hasOwn(FUNCTIONS, t) && take('(')) {
      const args = [sum()]
      while (take(',')) args.push(sum())
      close()
      return FUNCTIONS[t](...args)
    }
    return Object.hasOwn(vars, t) ? vars[t] : fail(`Unknown: ${t}`)
  }
  const signed = (): number => (take('-') ? -signed() : take('+') ? signed() : power())
  const power = (): number => {
    const v = atom()
    return take('^') ? v ** signed() : v
  }
  const product = () => {
    let v = signed()
    for (let op = take('*', '/'); op; op = take('*', '/')) v = op === '*' ? v * signed() : v / signed()
    return v
  }
  const sum = (): number => {
    let v = product()
    for (let op = take('+', '-'); op; op = take('+', '-')) v = op === '+' ? v + product() : v - product()
    return v
  }
  const v = sum()
  if (at < tokens.length) fail(`Unknown: ${tokens[at]}`)
  return Number.isFinite(v) ? v : fail('No result')
}
