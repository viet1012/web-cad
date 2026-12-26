import { AcApDocManager, AcApUiRegistry, type AcEdCommand, AcEdCommandStack } from '@mlightcad/cad-simple-viewer'

import { history } from '../io/history'
import { state } from '../state'
import { SpacingCmd } from './drafting'
import { DivideCmd, DonutCmd, MeasureCmd, TextCmd } from './draw'
import { FlatshotCmd } from './flatshot'
import { icons } from './icons'
import { AlignCmd, BreakCmd, LengthenCmd, MatchPropCmd, OverkillCmd } from './modify'
import { LayoutCmd, MviewCmd, PlotCmd, PlotWindowCmd } from './plot'
import { PurgeCmd } from './purge'
import {
  BoxCmd, ChamferEdgeCmd, ConeCmd, CylinderCmd, ExtrudeCmd, FilletEdgeCmd, IntersectCmd, LoftCmd, LookCmd, MassPropCmd, Mirror3dCmd, Move3dCmd,
  PressPullCmd, PyramidCmd, RevolveCmd, Rotate3dCmd, Scale3dCmd, ShadeCmd, ShellCmd, SliceCmd, SphereCmd, SubtractCmd, SweepCmd, TorusCmd, UnionCmd, WedgeCmd
} from './solids'
import { TableCmd, TableEditCmd } from './table'
import { askString, WriteCommand } from './prompt'

class SaveCmd extends WriteCommand {
  async execute() {
    const { save } = await import('../ui/actions')
    await save()
  }
}
class SaveAsCmd extends WriteCommand {
  async execute() {
    state.dialog = 'save'
  }
}

class HistoryCmd extends WriteCommand {
  async execute() {
    history.open = !history.open
  }
}
class VersionCmd extends WriteCommand {
  async execute() {
    const { createVersion } = await import('../ui/actions')
    const note = await askString('Enter a note for this version (Enter = no note):')
    if (note !== undefined) await createVersion(note)
  }
}
class CompareCmd extends WriteCommand {
  async execute() {
    const { compareWithFile } = await import('../ui/actions')
    compareWithFile()
  }
}

const GROUPS = { draw: 'Draw', modify: 'Modify', layout: 'Plot & Layout', cleanup: 'Clean up', history: 'Versions',
  solid: 'Solids', shape: 'From 2D', combine: 'Combine', edit3d: 'Edit 3D', view3d: '3D View' } as const
type Group = keyof typeof GROUPS
const TABS: Partial<Record<Group, [id: string, titleKey: string]>> = {
  history: ['webcad-history', 'webcad.historyTab'],
  ...Object.fromEntries((['solid', 'shape', 'combine', 'edit3d', 'view3d'] as const).map(g => [g, ['webcad-3d', 'webcad.solidTab']]))
}

interface Spec {
  name: string
  aliases: string[]
  label: string
  tip: string
  cmd: () => AcEdCommand
  /** Nhóm trên ribbon; bỏ trống = chỉ gõ lệnh. */
  group?: Group
}

/** Muốn thêm lệnh mới: viết class trong thư mục này rồi khai báo thêm một dòng ở đây. */
export const COMMANDS: Spec[] = [
  { name: 'text', aliases: ['DT', 'DTEXT'], label: 'Single line text', tip: 'Create single line text', cmd: () => new TextCmd(), group: 'draw' },
  { name: 'table', aliases: ['TB'], label: 'Table', tip: 'Create a table, or paste one from Excel', cmd: () => new TableCmd(), group: 'draw' },
  { name: 'tabledit', aliases: ['TE'], label: 'Edit table', tip: 'Edit a table', cmd: () => new TableEditCmd(), group: 'draw' },
  { name: 'donut', aliases: ['DO'], label: 'Donut', tip: 'Create filled rings', cmd: () => new DonutCmd(), group: 'draw' },
  { name: 'divide', aliases: ['DIV'], label: 'Divide', tip: 'Place points that divide an object into equal parts', cmd: () => new DivideCmd(), group: 'draw' },
  { name: 'measure', aliases: ['ME'], label: 'Measure', tip: 'Place points at a set spacing along an object', cmd: () => new MeasureCmd(), group: 'draw' },
  { name: 'break', aliases: ['BR'], label: 'Break', tip: 'Remove part of an object between two points', cmd: () => new BreakCmd(), group: 'modify' },
  { name: 'breakatpoint', aliases: [], label: 'Break at point', tip: 'Split an object at one point', cmd: () => new BreakCmd(true), group: 'modify' },
  { name: 'lengthen', aliases: ['LEN'], label: 'Lengthen', tip: 'Change the length of lines, arcs and open polylines', cmd: () => new LengthenCmd(), group: 'modify' },
  { name: 'align', aliases: ['AL'], label: 'Align', tip: 'Move, rotate and scale objects to line up with others', cmd: () => new AlignCmd(), group: 'modify' },
  { name: 'matchprop', aliases: ['MA'], label: 'Match properties', tip: 'Copy layer, color and style from one object to others', cmd: () => new MatchPropCmd(), group: 'modify' },
  { name: 'plot', aliases: ['PRINT'], label: 'Plot', tip: 'Print to PDF with paper size and scale', cmd: () => new PlotCmd(), group: 'layout' },
  { name: 'layout', aliases: ['LO'], label: 'Layout', tip: 'Add, rename or delete a layout', cmd: () => new LayoutCmd(), group: 'layout' },
  { name: 'mview', aliases: ['MV'], label: 'Viewport', tip: 'Add a scaled viewport to a layout', cmd: () => new MviewCmd(), group: 'layout' },
  { name: 'overkill', aliases: ['OK'], label: 'Delete duplicates', tip: 'Delete duplicate objects', cmd: () => new OverkillCmd(), group: 'cleanup' },
  { name: 'purge', aliases: ['PU'], label: 'Purge', tip: 'Remove unused blocks, layers and linetypes', cmd: () => new PurgeCmd(), group: 'cleanup' },
  { name: 'box', aliases: [], label: 'Box', tip: 'Create a 3D solid box', cmd: () => new BoxCmd(), group: 'solid' },
  { name: 'cylinder', aliases: ['CYL'], label: 'Cylinder', tip: 'Create a 3D solid cylinder', cmd: () => new CylinderCmd(), group: 'solid' },
  { name: 'cone', aliases: [], label: 'Cone', tip: 'Create a 3D solid cone, pointed or cut off', cmd: () => new ConeCmd(), group: 'solid' },
  { name: 'sphere', aliases: ['SPH'], label: 'Sphere', tip: 'Create a 3D solid sphere', cmd: () => new SphereCmd(), group: 'solid' },
  { name: 'torus', aliases: ['TOR'], label: 'Torus', tip: 'Create a 3D solid ring', cmd: () => new TorusCmd(), group: 'solid' },
  { name: 'wedge', aliases: ['WE'], label: 'Wedge', tip: 'Create a 3D solid wedge', cmd: () => new WedgeCmd(), group: 'solid' },
  { name: 'pyramid', aliases: ['PYR'], label: 'Pyramid', tip: 'Create a 3D solid pyramid with 3 to 32 sides', cmd: () => new PyramidCmd(), group: 'solid' },
  { name: 'extrude', aliases: ['EXT'], label: 'Extrude', tip: 'Give closed 2D shapes a height, with optional taper', cmd: () => new ExtrudeCmd(), group: 'shape' },
  { name: 'revolve', aliases: ['REV'], label: 'Revolve', tip: 'Spin closed 2D shapes around an axis', cmd: () => new RevolveCmd(), group: 'shape' },
  { name: 'sweep', aliases: ['SW'], label: 'Sweep', tip: 'Run a closed 2D shape along a path', cmd: () => new SweepCmd(), group: 'shape' },
  { name: 'loft', aliases: [], label: 'Loft', tip: 'Join closed sections into one solid', cmd: () => new LoftCmd(), group: 'shape' },
  { name: 'union', aliases: ['UNI'], label: 'Union', tip: 'Join 3D solids into one', cmd: () => new UnionCmd(), group: 'combine' },
  { name: 'subtract', aliases: ['SU'], label: 'Subtract', tip: 'Cut 3D solids out of others', cmd: () => new SubtractCmd(), group: 'combine' },
  { name: 'intersect', aliases: ['IN'], label: 'Intersect', tip: 'Keep only the part that 3D solids share', cmd: () => new IntersectCmd(), group: 'combine' },
  { name: 'slice', aliases: ['SL'], label: 'Slice', tip: 'Cut 3D solids with a plane', cmd: () => new SliceCmd(), group: 'combine' },
  { name: 'presspull', aliases: [], label: 'Press / Pull', tip: 'Push or pull a flat face, change the diameter of a hole or shaft, or extrude a closed shape', cmd: () => new PressPullCmd(), group: 'edit3d' },
  { name: 'filletedge', aliases: ['FE'], label: 'Fillet edge', tip: 'Round the edges of a 3D solid', cmd: () => new FilletEdgeCmd(), group: 'edit3d' },
  { name: 'chamferedge', aliases: ['CHE'], label: 'Chamfer edge', tip: 'Bevel the edges of a 3D solid', cmd: () => new ChamferEdgeCmd(), group: 'edit3d' },
  { name: 'solidshell', aliases: ['SHELL'], label: 'Shell', tip: 'Hollow out a 3D solid with a wall thickness', cmd: () => new ShellCmd(), group: 'edit3d' },
  { name: '3dmove', aliases: ['3M'], label: '3D Move', tip: 'Move objects in any direction, including up and down', cmd: () => new Move3dCmd(), group: 'edit3d' },
  { name: '3drotate', aliases: ['3R'], label: '3D Rotate', tip: 'Rotate objects around any axis', cmd: () => new Rotate3dCmd(), group: 'edit3d' },
  { name: '3dmirror', aliases: ['MIRROR3D'], label: '3D Mirror', tip: 'Mirror objects across any plane', cmd: () => new Mirror3dCmd(), group: 'edit3d' },
  { name: '3dscale', aliases: ['3S'], label: '3D Scale', tip: 'Scale objects by different factors in X, Y and Z', cmd: () => new Scale3dCmd(), group: 'edit3d' },
  { name: 'massprop', aliases: [], label: 'Volume', tip: 'Show volume, area, centroid and size of 3D solids', cmd: () => new MassPropCmd(), group: 'edit3d' },
  { name: 'viewtop', aliases: [], label: 'Top', tip: 'Look straight down (normal 2D view)', cmd: () => new LookCmd('Top'), group: 'view3d' },
  { name: 'viewfront', aliases: [], label: 'Front', tip: 'Look from the front', cmd: () => new LookCmd('Front'), group: 'view3d' },
  { name: 'viewright', aliases: [], label: 'Right', tip: 'Look from the right side', cmd: () => new LookCmd('Right'), group: 'view3d' },
  { name: 'viewse', aliases: ['ISO'], label: 'SE Isometric', tip: 'Look from above at an angle', cmd: () => new LookCmd('SE'), group: 'view3d' },
  { name: '3dview', aliases: ['-VIEW'], label: 'More views', tip: 'Choose Top, Bottom, Front, Back, Left, Right or an isometric view', cmd: () => new LookCmd(), group: 'view3d' },
  { name: 'flatshot', aliases: ['FSHOT'], label: '3D to 2D', tip: 'Draw 2D views of 3D solids, with visible and hidden lines', cmd: () => new FlatshotCmd(), group: 'view3d' },
  { name: 'shadetoggle', aliases: ['SHD'], label: 'Shaded / Wireframe', tip: 'Switch between shaded faces and lines only', cmd: () => new ShadeCmd(), group: 'view3d' },
  { name: 'history', aliases: ['HI'], label: 'Version history', tip: 'Show earlier versions of this drawing', cmd: () => new HistoryCmd(), group: 'history' },
  { name: 'saveversion', aliases: ['SV'], label: 'Save version', tip: 'Keep the current state as a version, with a note', cmd: () => new VersionCmd(), group: 'history' },
  { name: 'compare', aliases: [], label: 'Compare with file', tip: 'Compare this drawing with another DWG or DXF file', cmd: () => new CompareCmd(), group: 'history' },
  { name: 'plotwindow', aliases: [], label: '', tip: 'Pick the area to plot', cmd: () => new PlotWindowCmd() },
  { name: 'snap', aliases: ['SN', 'GRID'], label: '', tip: 'Set the spacing of the grid (F7) and snap (F9)', cmd: () => new SpacingCmd() },
  { name: 'qsave', aliases: ['SAVE'], label: '', tip: 'Save the drawing', cmd: () => new SaveCmd() },
  { name: 'saveas', aliases: ['DWGOUT'], label: '', tip: 'Save the drawing as DWG or DXF', cmd: () => new SaveAsCmd() }
]


export function registerCommands() {
  const stack = AcApDocManager.instance.commandManager
  for (const c of COMMANDS) {
    stack.addCommand(AcEdCommandStack.SYSTEMT_COMMAND_GROUP_NAME, c.name, c.name, c.cmd(), c.aliases)
  }
  const locales = ['en', 'zh', 'ja', 'ko', 'tr', 'cs', 'ar'] as const
  const messages = {
    webcad: { tab: 'Tools+', historyTab: 'History', solidTab: '3D', save: 'DWG / DXF…', ...GROUPS },
    command: { ACAD: Object.fromEntries(COMMANDS.map(c => [c.name, { description: c.tip }])) }
  }
  AcApUiRegistry.register({
    plugin: 'WebCad',
    messages: Object.fromEntries(locales.map(l => [l, messages])),
    menuItems: [{ id: 'webcad-saveas', parentId: 'file.export', labelKey: 'webcad.save', command: 'saveas' }],
    ribbonGroups: (Object.keys(GROUPS) as (keyof typeof GROUPS)[]).map((g, i) => ({
      id: `webcad-${g}`,
      tabId: TABS[g]?.[0] ?? 'webcad',
      tabTitleKey: TABS[g]?.[1] ?? 'webcad.tab',
      titleKey: `webcad.${g}`,
      order: i,
      items: COMMANDS.filter(c => c.group === g).map(c => ({
        id: `cmd-webcad-${c.name}`,
        command: c.name,
        label: c.label,
        tooltipKey: `command.ACAD.${c.name}.description`,
        iconSvg: icons[c.name],
        size: 'large' as const
      }))
    }))
  })
}
