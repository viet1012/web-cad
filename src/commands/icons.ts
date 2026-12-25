const svg = (body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`
const A = 'stroke="#409eff"'

export const icons: Record<string, string> = {
  text: svg(`<path d="M6 17 11 5l5 12M8 13h6"/><path ${A} d="M4 21h16"/>`),
  table: svg(`<rect x="3" y="4" width="18" height="16"/><path d="M3 9h18M3 14.5h18"/><path ${A} d="M9 9v11M15 9v11"/>`),
  tabledit: svg(`<path d="M12 20H3V4h18v7M3 9h18M9 9v11"/><path ${A} d="m14 20 .6-2.6 5-5 2 2-5 5z"/>`),
  donut: svg(`<circle cx="12" cy="12" r="8.5"/><circle ${A} cx="12" cy="12" r="4"/>`),
  divide: svg(`<path d="M3 12h18"/><path ${A} d="M9 9v6M15 9v6"/><path d="M3 10v4M21 10v4"/>`),
  measure: svg(`<path d="M3 14c5-9 11-9 18-4"/><path ${A} d="m7 7 2 3.5M12.5 5.5v4M18 6l-1.5 4"/>`),
  break: svg(`<path d="M3 12h5M16 12h5"/><path ${A} d="m9.5 8-1.5 4 1.5 4M14.5 8l1.5 4-1.5 4"/>`),
  breakatpoint: svg(`<path d="M3 12h8M13 12h8"/><path ${A} d="M12 6v12"/>`),
  lengthen: svg(`<path d="M3 12h9"/><path ${A} d="M12 12h9m-3-3 3 3-3 3"/><path d="M3 9v6"/>`),
  align: svg(`<path d="M3 20h18"/><rect x="5" y="12" width="8" height="5"/><path ${A} d="M14 9c1-4 4-5 6-5m-2.5-1.5L20 4l-1.5 2.5"/>`),
  matchprop: svg(`<path d="M5 4h11v5H5zM16 6h3v5h-7v3"/><path ${A} d="M10.5 14h3v7h-3z"/>`),
  plot: svg(`<path d="M7 9V3h10v6M7 17H4V9h16v8h-3"/><path ${A} d="M7 14h10v7H7z"/>`),
  layout: svg(`<rect x="4" y="3" width="16" height="18"/><path ${A} d="M7 6h10v8H7z"/><path d="M12 17.5h5"/>`),
  mview: svg(`<rect x="3" y="4" width="18" height="16"/><path ${A} d="M6.5 7.5h11v9h-11z"/><circle cx="12" cy="12" r="2"/>`),
  overkill: svg(`<path d="M4 7h12M4 11h12"/><path ${A} d="m15 15 5 5m0-5-5 5"/><path d="M4 15h7"/>`),
  purge: svg(`<path d="M5 7h14M10 4h4M7 7l1 13h8l1-13"/><path ${A} d="M10.5 11v5M13.5 11v5"/>`),
  history: svg(`<path d="M4 12a8 8 0 1 0 2.5-5.8L4 8.5M4 4v4.5h4.5"/><path ${A} d="M12 8v4.5l3 2"/>`),
  saveversion: svg(`<path d="M5 4h11l3 3v13H5zM8 4v5h7V4"/><path ${A} d="M12 12v5M9.5 14.5h5"/>`),
  compare: svg(`<path d="M10 4H4v16h6M14 4h6v16h-6"/><path ${A} d="M12 2v20"/><path d="M6.5 9h2M6.5 13h2M15.5 9h2"/>`)
}
