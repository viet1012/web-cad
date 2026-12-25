import { AcApDocManager, AcApUiRegistry, type AcEdCommand, AcEdCommandStack } from '@mlightcad/cad-simple-viewer'

import { history } from '../io/history'
import { state } from '../state'
import { DivideCmd, DonutCmd, MeasureCmd, TextCmd } from './draw'
import { icons } from './icons'
import { AlignCmd, BreakCmd, LengthenCmd, MatchPropCmd, OverkillCmd } from './modify'
import { LayoutCmd, MviewCmd, PlotCmd, PlotWindowCmd } from './plot'
import { PurgeCmd } from './purge'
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

const GROUPS = { draw: 'Draw', modify: 'Modify', layout: 'Plot & Layout', cleanup: 'Clean up', history: 'Versions' } as const

interface Spec {
  name: string
  aliases: string[]
  label: string
  tip: string
  cmd: () => AcEdCommand
  /** Nhóm trên ribbon; bỏ trống = chỉ gõ lệnh. */
  group?: keyof typeof GROUPS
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
  { name: 'history', aliases: ['HI'], label: 'Version history', tip: 'Show earlier versions of this drawing', cmd: () => new HistoryCmd(), group: 'history' },
  { name: 'saveversion', aliases: ['SV'], label: 'Save version', tip: 'Keep the current state as a version, with a note', cmd: () => new VersionCmd(), group: 'history' },
  { name: 'compare', aliases: [], label: 'Compare with file', tip: 'Compare this drawing with another DWG or DXF file', cmd: () => new CompareCmd(), group: 'history' },
  { name: 'plotwindow', aliases: [], label: '', tip: 'Pick the area to plot', cmd: () => new PlotWindowCmd() },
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
    webcad: { tab: 'Tools+', historyTab: 'History', save: 'DWG / DXF…', ...GROUPS },
    command: { ACAD: Object.fromEntries(COMMANDS.map(c => [c.name, { description: c.tip }])) }
  }
  AcApUiRegistry.register({
    plugin: 'WebCad',
    messages: Object.fromEntries(locales.map(l => [l, messages])),
    menuItems: [{ id: 'webcad-saveas', parentId: 'file.export', labelKey: 'webcad.save', command: 'saveas' }],
    ribbonGroups: (Object.keys(GROUPS) as (keyof typeof GROUPS)[]).map((g, i) => ({
      id: `webcad-${g}`,
      tabId: g === 'history' ? 'webcad-history' : 'webcad',
      tabTitleKey: g === 'history' ? 'webcad.historyTab' : 'webcad.tab',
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
