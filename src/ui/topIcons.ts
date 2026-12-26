const svg = (body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`
const BLUE = 'stroke="#409eff"'
const disk = (extra = '') => `<path d="M4 5.500A1.500 1.500 0 0 1 5.500 4H16l4 4v${extra ? '2.500' : '10.500A1.500 1.500 0 0 1 18.500 20h-13A1.500 1.500 0 0 1 4 18.500z'}${extra ? 'M11 20H5.500A1.500 1.500 0 0 1 4 18.500v-13' : ''}"/><path ${BLUE} d="M8 4v5h7V4${extra ? 'M8 20v-6h5' : 'M7.500 20v-6h9v6'}"/>${extra}`

/** Dãy biểu tượng ở góc trái, theo thứ tự Quick Access Toolbar của AutoCAD. */
export const topIcons = {
  new: svg(`<path d="M6 3h8l4 4v14H6z"/><path ${BLUE} d="M14 3v4h4"/>`),
  open: svg(`<path d="M3 19V6a1 1 0 0 1 1-1h5l2 2h7a1 1 0 0 1 1 1v2"/><path ${BLUE} d="M3 19l3-9h16l-3 9z"/>`),
  save: svg(disk()),
  saveAs: svg(disk(`<path d="m13.500 20.500.700-2.700 5.300-5.300 2 2-5.300 5.300z"/>`)),
  plot: svg(`<path d="M7 9V3.500h10V9M7 17H4.500A1.500 1.500 0 0 1 3 15.500v-5A1.500 1.500 0 0 1 4.500 9h15a1.500 1.500 0 0 1 1.500 1.500v5a1.500 1.500 0 0 1-1.500 1.500H17"/><path ${BLUE} d="M7 14h10v6.500H7z"/>`),
  undo: svg(`<path d="M9 14 4 9l5-5"/><path d="M4 9h10.500a5.500 5.500 0 0 1 0 11H11"/>`),
  redo: svg(`<path d="m15 14 5-5-5-5"/><path d="M20 9H9.500a5.500 5.500 0 0 0 0 11H13"/>`)
}
