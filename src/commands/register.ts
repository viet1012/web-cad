import { AcApDocManager, AcApUiRegistry, type AcApUiRibbonItem, type AcEdCommand, AcEdCommandStack } from '@mlightcad/cad-simple-viewer'

import { history } from '../io/history'
import { state } from '../state'
import { SpacingCmd } from './drafting'
import { DivideCmd, DonutCmd, MeasureCmd, TextCmd } from './draw'
import { SvgCmd } from './exports'
import { FlatshotCmd } from './flatshot'
import { GripMoveCmd } from './grips'
import { icons } from './icons'
import { AlignCmd, BreakCmd, LengthenCmd, MatchPropCmd, OverkillCmd } from './modify'
import { LayoutCmd, MviewCmd, PlotCmd, PlotWindowCmd } from './plot'
import { PurgeCmd } from './purge'
import { type Button, type Panel, PANELS, TABS } from './ribbon'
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

class AgentRulesCmd extends WriteCommand {
  async execute() {
    state.dialog = 'rules'
  }
}

class HistoryCmd extends WriteCommand {
  async execute() {
    history.open = !history.open
  }
}
class RevisionCmd extends WriteCommand {
  async execute() {
    const { revision } = await import('../ui/revision')
    if (revision.now) revision.open = !revision.open
    else this.warn('There is no revised sheet yet. Ask the AI agent to draw a product, or type "đổi … thành …".')
  }
}
class CheckTextCmd extends WriteCommand {
  async execute() {
    const { toggleCheck } = await import('../ui/check')
    if (!toggleCheck()) this.warn('This drawing has no text read from a scan.')
  }
}
class ScanImageCmd extends WriteCommand {
  async execute() {
    const { toggleUnderlay } = await import('../ui/underlay')
    if (!toggleUnderlay()) this.warn('There is no original image for this drawing. Open the scan again to get it.')
  }
}
class CleanScanCmd extends WriteCommand {
  async execute() {
    const { cleanScan } = await import('../ui/check')
    const done = cleanScan()
    if (done && !done.rings && !done.dashes && !done.lines) this.warn('Found no broken circles, broken center lines or duplicate lines.')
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

interface Spec {
  name: string
  aliases: string[]
  label: string
  tip: string
  cmd: () => AcEdCommand
}

/** Muốn thêm lệnh mới: viết class trong thư mục này rồi khai báo thêm một dòng ở đây. Muốn có nút thì thêm vào ribbon.ts. */
export const COMMANDS: Spec[] = [
  { name: 'text', aliases: ['DT', 'DTEXT'], label: 'Single line text', tip: 'Create single line text', cmd: () => new TextCmd() },
  { name: 'table', aliases: ['TB'], label: 'Table', tip: 'Create a table, or paste one from Excel', cmd: () => new TableCmd() },
  { name: 'tabledit', aliases: ['TE'], label: 'Edit table', tip: 'Edit a table', cmd: () => new TableEditCmd() },
  { name: 'donut', aliases: ['DO'], label: 'Donut', tip: 'Create filled rings', cmd: () => new DonutCmd() },
  { name: 'divide', aliases: ['DIV'], label: 'Divide', tip: 'Place points that divide an object into equal parts', cmd: () => new DivideCmd() },
  { name: 'measure', aliases: ['ME'], label: 'Measure', tip: 'Place points at a set spacing along an object', cmd: () => new MeasureCmd() },
  { name: 'break', aliases: ['BR'], label: 'Break', tip: 'Remove part of an object between two points', cmd: () => new BreakCmd() },
  { name: 'breakatpoint', aliases: [], label: 'Break at point', tip: 'Split an object at one point', cmd: () => new BreakCmd(true) },
  { name: 'lengthen', aliases: ['LEN'], label: 'Lengthen', tip: 'Change the length of lines, arcs and open polylines', cmd: () => new LengthenCmd() },
  { name: 'align', aliases: ['AL'], label: 'Align', tip: 'Move, rotate and scale objects to line up with others', cmd: () => new AlignCmd() },
  { name: 'matchprop', aliases: ['MA'], label: 'Match properties', tip: 'Copy layer, color and style from one object to others', cmd: () => new MatchPropCmd() },
  { name: 'plot', aliases: ['PRINT'], label: 'Plot', tip: 'Print to a printer or PDF with paper size and scale', cmd: () => new PlotCmd() },
  { name: 'layout', aliases: ['LO'], label: 'Layout', tip: 'Add, rename or delete a layout', cmd: () => new LayoutCmd() },
  { name: 'mview', aliases: ['MV'], label: 'Viewport', tip: 'Add a scaled viewport to a layout', cmd: () => new MviewCmd() },
  { name: 'overkill', aliases: ['OK'], label: 'Delete duplicates', tip: 'Delete duplicate objects', cmd: () => new OverkillCmd() },
  { name: 'purge', aliases: ['PU'], label: 'Purge', tip: 'Remove unused blocks, layers and linetypes', cmd: () => new PurgeCmd() },
  { name: 'box', aliases: [], label: 'Box', tip: 'Create a 3D solid box', cmd: () => new BoxCmd() },
  { name: 'cylinder', aliases: ['CYL'], label: 'Cylinder', tip: 'Create a 3D solid cylinder', cmd: () => new CylinderCmd() },
  { name: 'cone', aliases: [], label: 'Cone', tip: 'Create a 3D solid cone, pointed or cut off', cmd: () => new ConeCmd() },
  { name: 'sphere', aliases: ['SPH'], label: 'Sphere', tip: 'Create a 3D solid sphere', cmd: () => new SphereCmd() },
  { name: 'torus', aliases: ['TOR'], label: 'Torus', tip: 'Create a 3D solid ring', cmd: () => new TorusCmd() },
  { name: 'wedge', aliases: ['WE'], label: 'Wedge', tip: 'Create a 3D solid wedge', cmd: () => new WedgeCmd() },
  { name: 'pyramid', aliases: ['PYR'], label: 'Pyramid', tip: 'Create a 3D solid pyramid with 3 to 32 sides', cmd: () => new PyramidCmd() },
  { name: 'extrude', aliases: ['EXT'], label: 'Extrude', tip: 'Give closed 2D shapes a height, with optional taper', cmd: () => new ExtrudeCmd() },
  { name: 'revolve', aliases: ['REV'], label: 'Revolve', tip: 'Spin closed 2D shapes around an axis', cmd: () => new RevolveCmd() },
  { name: 'sweep', aliases: ['SW'], label: 'Sweep', tip: 'Run a closed 2D shape along a path', cmd: () => new SweepCmd() },
  { name: 'loft', aliases: [], label: 'Loft', tip: 'Join closed sections into one solid', cmd: () => new LoftCmd() },
  { name: 'union', aliases: ['UNI'], label: 'Union', tip: 'Join 3D solids into one', cmd: () => new UnionCmd() },
  { name: 'subtract', aliases: ['SU'], label: 'Subtract', tip: 'Cut 3D solids out of others', cmd: () => new SubtractCmd() },
  { name: 'intersect', aliases: ['IN'], label: 'Intersect', tip: 'Keep only the part that 3D solids share', cmd: () => new IntersectCmd() },
  { name: 'slice', aliases: ['SL'], label: 'Slice', tip: 'Cut 3D solids with a plane', cmd: () => new SliceCmd() },
  { name: 'presspull', aliases: [], label: 'Press / Pull', tip: 'Push or pull a flat face, change the diameter of a hole or shaft, or extrude a closed shape', cmd: () => new PressPullCmd() },
  { name: 'filletedge', aliases: ['FE'], label: 'Fillet edge', tip: 'Round the edges of a 3D solid', cmd: () => new FilletEdgeCmd() },
  { name: 'chamferedge', aliases: ['CHE'], label: 'Chamfer edge', tip: 'Bevel the edges of a 3D solid', cmd: () => new ChamferEdgeCmd() },
  { name: 'solidshell', aliases: ['SHELL'], label: 'Shell', tip: 'Hollow out a 3D solid with a wall thickness', cmd: () => new ShellCmd() },
  { name: '3dmove', aliases: ['3M'], label: '3D Move', tip: 'Move objects in any direction, including up and down', cmd: () => new Move3dCmd() },
  { name: '3drotate', aliases: ['3R'], label: '3D Rotate', tip: 'Rotate objects around any axis', cmd: () => new Rotate3dCmd() },
  { name: '3dmirror', aliases: ['MIRROR3D'], label: '3D Mirror', tip: 'Mirror objects across any plane', cmd: () => new Mirror3dCmd() },
  { name: '3dscale', aliases: ['3S'], label: '3D Scale', tip: 'Scale objects by different factors in X, Y and Z', cmd: () => new Scale3dCmd() },
  { name: 'massprop', aliases: [], label: 'Volume', tip: 'Show volume, area, centroid and size of 3D solids', cmd: () => new MassPropCmd() },
  { name: 'viewtop', aliases: ['PLAN'], label: 'Top', tip: 'Look straight down (normal 2D view)', cmd: () => new LookCmd('Top') },
  { name: 'viewfront', aliases: [], label: 'Front', tip: 'Look from the front', cmd: () => new LookCmd('Front') },
  { name: 'viewright', aliases: [], label: 'Right', tip: 'Look from the right side', cmd: () => new LookCmd('Right') },
  { name: 'viewse', aliases: ['ISO'], label: 'SE Isometric', tip: 'Look from above at an angle', cmd: () => new LookCmd('SE') },
  { name: '3dview', aliases: ['-VIEW'], label: 'More views', tip: 'Choose Top, Bottom, Front, Back, Left, Right or an isometric view', cmd: () => new LookCmd() },
  { name: 'flatshot', aliases: ['FSHOT'], label: '3D to 2D', tip: 'Draw 2D views of 3D solids, with visible and hidden lines', cmd: () => new FlatshotCmd() },
  { name: 'shadetoggle', aliases: ['SHD'], label: 'Shaded / Wireframe', tip: 'Switch between shaded faces and lines only', cmd: () => new ShadeCmd() },
  { name: 'history', aliases: ['HI'], label: 'Version history', tip: 'Show earlier versions of this drawing', cmd: () => new HistoryCmd() },
  { name: 'saveversion', aliases: ['SV'], label: 'Save version', tip: 'Keep the current state as a version, with a note', cmd: () => new VersionCmd() },
  { name: 'compare', aliases: [], label: 'Compare with file', tip: 'Compare this drawing with another DWG or DXF file', cmd: () => new CompareCmd() },
  { name: 'revision', aliases: [], label: 'Revised sheet', tip: 'Show what changed between the original sheet and the revised sheet', cmd: () => new RevisionCmd() },
  { name: 'checktext', aliases: ['CT'], label: 'Check scanned text', tip: 'Compare text read from a scan with the original image', cmd: () => new CheckTextCmd() },
  { name: 'scanimage', aliases: ['SI'], label: 'Original image', tip: 'Show or hide the scanned image under the drawing', cmd: () => new ScanImageCmd() },
  { name: 'cleanscan', aliases: ['CLS'], label: 'Clean up scan', tip: 'Rebuild circles, center lines and hidden lines that a scan broke into pieces, and delete duplicate lines', cmd: () => new CleanScanCmd() },
  { name: 'agentrules', aliases: [], label: 'Agent Rules', tip: 'Choose the rule files that the AI agent follows', cmd: () => new AgentRulesCmd() },
  { name: 'csvg', aliases: ['SVGOUT'], label: '', tip: 'Export the drawing as SVG', cmd: () => new SvgCmd() },
  { name: 'gripmove', aliases: [], label: '', tip: 'Move the grip you clicked', cmd: () => new GripMoveCmd() },
  { name: 'plotwindow', aliases: [], label: '', tip: 'Pick the area to plot', cmd: () => new PlotWindowCmd() },
  { name: 'snap', aliases: ['SN', 'GRID'], label: '', tip: 'Set the spacing of the grid (F7) and snap (F9)', cmd: () => new SpacingCmd() },
  { name: 'qsave', aliases: ['SAVE'], label: '', tip: 'Save the drawing', cmd: () => new SaveCmd() },
  { name: 'saveas', aliases: ['DWGOUT'], label: '', tip: 'Save the drawing as DWG or DXF', cmd: () => new SaveAsCmd() }
]

function toItem(panel: Panel, b: Button, inside = ''): AcApUiRibbonItem {
  const id = `${panel.id}${inside}-${b.command}`
  return {
    id,
    command: b.more ? undefined : b.command,
    label: b.label ?? COMMANDS.find(c => c.name === b.command)?.label,
    tooltipKey: `command.ACAD.${b.command}.description`,
    iconSvg: icons[b.command],
    size: b.small ? 'small' : 'large',
    hideLabel: b.iconOnly,
    after: b.after,
    children: b.more?.map(m => toItem(panel, m, '-more'))
  }
}

export function registerCommands() {
  const stack = AcApDocManager.instance.commandManager
  for (const c of COMMANDS) {
    stack.addCommand(AcEdCommandStack.SYSTEMT_COMMAND_GROUP_NAME, c.name, c.name, c.cmd(), c.aliases)
  }
  const locales = ['en', 'zh', 'ja', 'ko', 'tr', 'cs', 'ar'] as const
  const messages = {
    scad: { save: 'DWG / DXF…', tab: { ...TABS }, panel: Object.fromEntries(PANELS.flatMap(p => (p.title ? [[p.id, p.title]] : []))) },
    command: { ACAD: Object.fromEntries(COMMANDS.map(c => [c.name, { description: c.tip }])) }
  }
  AcApUiRegistry.register({
    plugin: 'S-CAD',
    messages: Object.fromEntries(locales.map(l => [l, messages])),
    menuItems: [{ id: 'scad-saveas', parentId: 'file.export', labelKey: 'scad.save', command: 'saveas' }],
    ribbonGroups: PANELS.map((p, order) => ({
      id: p.id,
      tabId: p.tab,
      tabTitleKey: p.tab in TABS ? `scad.tab.${p.tab}` : undefined,
      titleKey: p.title && `scad.panel.${p.id}`,
      merge: p.into,
      order,
      items: p.buttons.map(b => toItem(p, b))
    }))
  })
}
