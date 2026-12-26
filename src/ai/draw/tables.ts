import type { Rule } from '../rules.ts'
import { type Product, readProduct } from './product.ts'

/** Khớp mã sản phẩm đúng cả từ; gõ thiếu gạch nối vẫn nhận. */
export const words = (code: string) => new RegExp(`(?<![\\p{L}\\d])${code.split(/[-_\s]+/).map(w => w.replace(/[^\p{L}\d]/gu, '\\$&')).join('[-_\\s]*')}(?![\\p{L}\\d])`, 'iu')

/** Các bảng sản phẩm đang bật. */
export const readTables = (list: Rule[]) =>
  list.filter(r => r.on && /\.json$/i.test(r.name)).flatMap((r): Product[] => {
    try {
      return [readProduct(r.text)]
    } catch (e) {
      console.error(`Bảng ${r.name}:`, e)
      return []
    }
  })
