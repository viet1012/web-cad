/** Chỗ đặt nút trên ribbon, theo cách sắp của AutoCAD. File này chỉ có dữ liệu, để kiểm tra được ngoài trình duyệt. */

export interface Button {
  command: string
  /** Tên trên nút; bỏ trống = lấy trong register.ts. Lệnh có sẵn của thư viện thì phải ghi. */
  label?: string
  small?: boolean
  /** Chỉ hiện icon, tên nằm trong chú thích. */
  iconOnly?: boolean
  /** Đặt ngay sau nút này của thư viện (chỉ dùng khi chèn vào nhóm có sẵn). */
  after?: string
  /** Nút thả xuống. */
  more?: Button[]
}

export interface Panel {
  /** Mã nhóm. Có `into` thì đây là nhóm có sẵn của thư viện. */
  id: string
  tab: string
  title?: string
  into?: boolean
  buttons: Button[]
}

/** Tab do app thêm: mã và tên hiển thị. Tên không dịch, để nhận ra tab khi sắp thứ tự. */
export const TABS = {
  'scad-annotate': 'Annotate',
  'scad-3d': '3D Tools',
  'scad-manage': 'Manage',
  'scad-output': 'Output'
} as const

const large = (...commands: string[]): Button[] => commands.map(command => ({ command }))
const small = (after: string, iconOnly: boolean, ...commands: string[]): Button[] => commands.map(command => ({ command, small: true, iconOnly, after }))

export const PANELS: Panel[] = [
  {
    id: 'home-draw',
    tab: 'home',
    into: true,
    buttons: [
      ...small('cmd-hatch', true, 'donut', 'divide', 'measure', 'boundary'),
      { command: 'wipeout', label: 'More', small: true, iconOnly: true, after: 'cmd-hatch', more: large('wipeout', 'region', 'solid', '3dpoly', 'blend') },
      ...small('cmd-hatch', true, 'hatchedit')
    ]
  },
  {
    id: 'home-modify',
    tab: 'home',
    into: true,
    buttons: [
      { command: 'copy', label: 'Copy', small: true, after: 'cmd-scale' },
      ...small('cmd-scale', false, 'lengthen', 'align'),
      ...small('cmd-explode', true, 'break', 'breakatpoint', 'overkill', 'pedit', 'splinedit'),
      { command: 'draworder', label: 'More', small: true, iconOnly: true, after: 'cmd-explode', more: large('draworder', 'reverse', 'burst', 'ncopy', 'flatten') }
    ]
  },
  {
    id: 'home-layer',
    tab: 'home',
    into: true,
    buttons: [{ command: 'laymcur', label: 'Layer Tools', small: true, after: 'cmd-layer', more: large('laymcur', 'laymch', 'copytolayer', 'laymrg', 'setbylayer', 'layerstate') }]
  },
  { id: 'home-utilities', tab: 'home', into: true, buttons: small('cmd-qselect', false, 'list', 'selectsimilar', 'isolateobjects') },
  { id: 'home-annotation', tab: 'home', into: true, buttons: small('cmd-mleader', false, 'text', 'table', 'dim') },
  { id: 'home-properties', tab: 'home', into: true, buttons: [{ command: 'matchprop', after: 'cmd-properties' }] },

  {
    id: 'scad-text',
    tab: 'scad-annotate',
    title: 'Text',
    buttons: [{ command: 'mtext', label: 'Multiline Text' }, { command: 'text' }, { command: 'style', label: 'Text Style' }, { command: 'textedit' }, { command: 'tcase', label: 'Text Tools', more: large('tcase', 'scaletext', 'justifytext', 'textalign', 'tcount') }]
  },
  {
    id: 'scad-dimensions',
    tab: 'scad-annotate',
    title: 'Dimensions',
    buttons: [
      { command: 'dimlinear', label: 'Linear' },
      { command: 'dimaligned', label: 'Aligned' },
      { command: 'dimangular', label: 'Angular' },
      { command: 'dimradius', label: 'Radius' },
      { command: 'dimdiameter', label: 'Diameter' },
      {
        command: 'dimcontinue',
        label: 'More',
        more: [
          { command: 'dimcontinue', label: 'Continue' },
          { command: 'dimbaseline', label: 'Baseline' },
          { command: 'dimarc', label: 'Arc Length' },
          { command: 'dimordinate', label: 'Ordinate' },
          { command: 'qdim' },
          { command: 'dimspace' },
          { command: 'dimbreak' },
          { command: 'dimtedit' }
        ]
      },
      { command: 'dimstyle', label: 'Dimension Style' }
    ]
  },
  {
    id: 'scad-leaders',
    tab: 'scad-annotate',
    title: 'Leaders',
    buttons: [
      { command: 'mleader', label: 'Multileader' },
      { command: 'mleaderedit', label: 'Add Leader' },
      { command: 'mleaderalign' },
      { command: 'mleaderstyle', label: 'Multileader Style' }
    ]
  },
  { id: 'scad-symbols', tab: 'scad-annotate', title: 'Centerlines & Tolerance', buttons: large('dimcenter', 'centerline', 'tolerance') },
  { id: 'scad-tables', tab: 'scad-annotate', title: 'Tables', buttons: large('table', 'tabledit') },

  { id: 'scad-modeling', tab: 'scad-3d', title: 'Modeling', buttons: large('box', 'cylinder', 'cone', 'sphere', 'torus', 'wedge', 'pyramid') },
  { id: 'scad-from2d', tab: 'scad-3d', title: 'From 2D', buttons: large('extrude', 'revolve', 'sweep', 'loft', 'presspull', 'region') },
  { id: 'scad-boolean', tab: 'scad-3d', title: 'Boolean', buttons: large('union', 'subtract', 'intersect') },
  { id: 'scad-solidedit', tab: 'scad-3d', title: 'Solid Editing', buttons: large('slice', 'filletedge', 'chamferedge', 'solidshell') },
  { id: 'scad-modify3d', tab: 'scad-3d', title: 'Modify 3D', buttons: large('3dmove', '3drotate', '3dmirror', '3dscale') },
  { id: 'scad-section', tab: 'scad-3d', title: 'Section & Info', buttons: large('flatshot', 'massprop') },

  { id: 'scad-views3d', tab: 'view', title: '3D Views', buttons: large('viewtop', 'viewfront', 'viewright', 'viewse', '3dview', 'shadetoggle') },

  { id: 'scad-cleanup', tab: 'scad-manage', title: 'Cleanup', buttons: large('purge', 'overkill', 'rename') },
  { id: 'scad-data', tab: 'scad-manage', title: 'Data', buttons: large('list', 'id', 'cal', 'count', 'dataextraction') },
  { id: 'scad-versions', tab: 'scad-manage', title: 'Versions', buttons: large('history', 'saveversion', 'compare', 'revision') },
  { id: 'scad-scan', tab: 'scad-manage', title: 'Scan', buttons: large('checktext', 'scanimage', 'cleanscan') },

  { id: 'scad-plot', tab: 'scad-output', title: 'Plot', buttons: large('plot') },
  { id: 'scad-layouts', tab: 'scad-output', title: 'Layouts', buttons: large('layout', 'mview') },
  {
    id: 'scad-export',
    tab: 'scad-output',
    title: 'Export',
    buttons: [{ command: 'saveas', label: 'DWG / DXF' }, { command: 'pngout', label: 'PNG Image' }, { command: 'wblock' }]
  },

  { id: 'scad-agent', tab: 'ai', title: 'Agents', buttons: large('agentrules') }
]

/** Vị trí của tab do app thêm. */
const MINE: Record<string, number> = { Annotate: 20, '3D Tools': 30, Manage: 50, Output: 60 }
/** Ba tab đầu của thư viện: Home, Insert, View. Tên các tab này đổi theo ngôn ngữ nên nhận theo thứ tự. */
const THEIRS = [0, 10, 40]

/** Số thứ tự hiển thị cho từng tab, theo danh sách tên tab hiện có. */
export function tabOrder(titles: string[]): number[] {
  let seen = 0
  return titles.map(title => {
    if (title in MINE) return MINE[title]
    const at = seen++
    return THEIRS[at] ?? 70 + at
  })
}
