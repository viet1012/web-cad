export interface Snap {
  word: string
  name: string
  note: string
}

/** Tính điểm từ điểm khác. */
export const FROM_POINTS: Snap[] = [
  { word: 'FROM', name: 'From', note: 'Cách một điểm gốc' },
  { word: 'M2P', name: 'Mid Between 2 Points', note: 'Giữa hai điểm' }
]
/** Point filters: lấy riêng từng toạ độ từ những điểm khác nhau. */
export const FILTERS: Snap[] = [
  { word: '.X', name: '.X', note: 'Lấy X, chỉ tiếp Y và Z' },
  { word: '.Y', name: '.Y', note: 'Lấy Y, chỉ tiếp X và Z' },
  { word: '.Z', name: '.Z', note: 'Lấy Z, chỉ tiếp X và Y' },
  { word: '.XY', name: '.XY', note: 'Lấy X và Y, chỉ tiếp Z' },
  { word: '.XZ', name: '.XZ', note: 'Lấy X và Z, chỉ tiếp Y' },
  { word: '.YZ', name: '.YZ', note: 'Lấy Y và Z, chỉ tiếp X' }
]
/** Kiểu bắt điểm dùng cho một lần bấm. */
export const SNAPS: Snap[] = [
  { word: 'END', name: 'Endpoint', note: 'Đầu mút' },
  { word: 'MID', name: 'Midpoint', note: 'Trung điểm' },
  { word: 'INT', name: 'Intersection', note: 'Giao điểm' },
  { word: 'CEN', name: 'Center', note: 'Tâm' },
  { word: 'QUA', name: 'Quadrant', note: 'Điểm phần tư' },
  { word: 'TAN', name: 'Tangent', note: 'Tiếp tuyến' },
  { word: 'PER', name: 'Perpendicular', note: 'Vuông góc' },
  { word: 'NOD', name: 'Node', note: 'Điểm (POINT)' },
  { word: 'INS', name: 'Insert', note: 'Điểm chèn' },
  { word: 'NEA', name: 'Nearest', note: 'Gần nhất trên nét' },
  { word: 'NON', name: 'None', note: 'Không bắt điểm' }
]
