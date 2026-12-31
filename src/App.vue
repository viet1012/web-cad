<script setup lang="ts">
import type { AcTrView2d } from '@mlightcad/cad-simple-viewer'
import { defineAsyncComponent, ref, watch } from 'vue'
import { installZoomRepair } from './commands/zoom'
import { registerDwgConverter } from './io/dwgConverter'
import { history } from './io/history'
import { resolveDataUrl } from './io/dataUrl'
import { exportDxf } from './io/exportDxf'
import { installReader } from './io/source'
import { keepWorkingInBackground } from './perf/backgroundFrames'
import { guardGraphics } from './perf/graphics'
import { state } from './state'
import AgentRulesDialog from './ui/AgentRulesDialog.vue'
import CheckPanel from './ui/CheckPanel.vue'
import CompareFrame from './ui/CompareFrame.vue'
import DraftBar from './ui/DraftBar.vue'
import HatchDialog from './ui/HatchDialog.vue'
import HistoryPanel from './ui/HistoryPanel.vue'
import KeysDialog from './ui/KeysDialog.vue'
import LayerStateDialog from './ui/LayerStateDialog.vue'
import RevisionPanel from './ui/RevisionPanel.vue'
import PlotDialog from './ui/PlotDialog.vue'
import QuickProps from './ui/QuickProps.vue'
import SaveDialog from './ui/SaveDialog.vue'
import ScanDialog from './ui/ScanDialog.vue'
import SnapMenu from './ui/SnapMenu.vue'
import StartScreen from './ui/StartScreen.vue'
import TableDialog from './ui/TableDialog.vue'
import TopBar from './ui/TopBar.vue'
import { guardLeaving, importPdfHere, openHere, run, save, watchUndo } from './ui/actions'
import { check, installCheck, lookForScan } from './ui/check'
import { onScanned } from './ui/scan'
import { installUnderlay } from './ui/underlay'
import { installRevision, revision } from './ui/revision'
import { graphicsHooks } from './ui/graphicsNotices'
import { installQuickProps, quick as quickProps } from './ui/quickProps'
import { installCoordinateKeys } from './ui/coordinateKeys'
import { installShortcuts } from './ui/shortcuts'

const Viewer = defineAsyncComponent(() => import('@mlightcad/cad-editor').then(m => m.MlCadViewer))
const dataUrl = ref('')
const file = ref<File>()

keepWorkingInBackground()
registerDwgConverter()
installReader({ remember: true })
installCoordinateKeys()
installZoomRepair()
const drawing = () => state.ready && !state.compare && !state.dialog && !state.busy && !state.keysHelp
installShortcuts(drawing, run)
const pendingUrl = resolveDataUrl()

async function start(source: NonNullable<typeof state.source>) {
  dataUrl.value = await pendingUrl
  file.value = source.kind === 'file' ? source.file : undefined
  state.fileName = source.kind === 'file' ? source.file.name : 'Bản vẽ mới'
  state.source = source
}

onScanned(f => void (state.source ? openHere(f) : start({ kind: 'file', file: f })))
/** PDF chờ đọc bằng bộ đọc của thư viện, sau khi khung vẽ sẵn sàng. */
let quickPdf: File | undefined
async function quick(f: File) {
  if (state.source) await importPdfHere(f)
  else {
    quickPdf = f
    await start({ kind: 'new' })
  }
}

async function created() {
  const { AcApDocManager, layoutBackgroundColorFromRgb } = await import('@mlightcad/cad-simple-viewer')
  const { AcDbSystemVariables, AcDbSysVarManager } = await import('@mlightcad/data-model')
  const { registerCommands } = await import('./commands/register')
  const { installSpaceInput } = await import('./commands/space')
  const { installOrtho } = await import('./commands/ortho')
  const { installPointInput } = await import('./commands/pointInput')
  const { installOverlay } = await import('./commands/overlay')
  const { installFunctionKeys } = await import('./commands/drafting')
  const { installCtrlPan, installPanEscape } = await import('./commands/pan')
  const { installGrips } = await import('./commands/grips')
  const { installDimBlocks } = await import('./commands/dimBlock')
  const { installHatchPick } = await import('./commands/pline')
  const { installBlockNames, installNumberVars } = await import('./commands/organize')
  const { installDoubleClick } = await import('./commands/doubleClick')
  const { installExports } = await import('./commands/exports')
  const { installSolidShading } = await import('./commands/solidMesh')
  const { startAutosave, watchDocument } = await import('./io/autosave')
  const app = AcApDocManager.instance
  registerCommands()
  installSpaceInput()
  installPointInput()
  installOrtho()
  installFunctionKeys()
  installPanEscape(drawing)
  installCtrlPan()
  installGrips()
  installHatchPick()
  installDimBlocks()
  installBlockNames()
  installNumberVars()
  installDoubleClick(drawing)
  installOverlay()
  installExports()
  guardLeaving()
  watchUndo()
  installSolidShading()
  installRevision()
  installCheck()
  installUnderlay()
  installQuickProps()
  const guard = () => app.curView && guardGraphics(app.curView as AcTrView2d, graphicsHooks)
  guard()
  const { keepTabOrder } = await import('./ui/ribbonTabs')
  keepTabOrder()
  // Nền vùng vẽ như AutoCAD; người dùng vẫn đổi trắng, đen được bằng SWITCHBG.
  let painted = false
  const paint = () => {
    const db = app.curDocument?.database
    if (painted || !db) return
    painted = true
    AcDbSysVarManager.instance().setVar(AcDbSystemVariables.MODELBKCOLOR, layoutBackgroundColorFromRgb(0x212830), db)
  }
  paint()
  const { layoutTabs, refreshLayoutTabs, rememberLayouts } = await import('./ui/layoutTabs')
  app.events.documentActivated.addEventListener(args => {
    if (layoutTabs.refreshing) return
    guard()
    paint()
    rememberLayouts()
    watchDocument(args.operationId)
    void lookForScan()
    state.ready = true
  })
  const { leaveMissingLayout } = await import('./commands/layouts')
  app.editor.events.commandEnded.addEventListener(() => {
    leaveMissingLayout(app.curDocument.database)
    refreshLayoutTabs()
  })
  void import('./ai/consent').then(m => m.guardAi()).catch(e => console.error('Không gắn được bước hỏi trước khi gửi AI:', e))
  startAutosave()
  if (quickPdf) await importPdfHere(quickPdf)
  else if (state.source?.kind === 'new') await app.newDocument()
  else if (app.curDocument?.database && app.curDocument.fileName) {
    watchDocument()
    void lookForScan()
    state.ready = true
  }
  if (import.meta.env.DEV || location.search.includes('debug')) Object.assign(window, { cad: app, cadState: state, cadExport: exportDxf })
}

// Đóng hộp thoại hoặc chạy xong thì trả bàn phím về bản vẽ để gõ lệnh được ngay.
watch(
  () => !state.dialog && !state.busy && !state.compare,
  idle => {
    if (idle) setTimeout(() => !state.dialog && document.querySelector<HTMLElement>('.ml-cad-container')?.focus(), 350)
  }
)

watch(
  () => (history.open || check.open || (revision.open && !!revision.now)) && state.ready,
  open => document.documentElement.classList.toggle('history-open', open)
)

function home() {
  if (state.dirty && !confirm('Bản vẽ có thay đổi chưa lưu. Vẫn về màn hình bắt đầu?')) return
  state.dirty = false
  location.reload()
}

window.addEventListener(
  'keydown',
  e => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 's' && state.ready && !state.compare) {
      e.preventDefault()
      e.stopPropagation()
      if (e.shiftKey) state.dialog = 'save'
      else void save()
    }
  },
  true
)
</script>

<template>
  <StartScreen v-if="!state.source" @new="start({ kind: 'new' })" @open="f => start({ kind: 'file', file: f })" />
  <ScanDialog @quick="quick" />
  <template v-if="state.source">
    <TopBar @home="home" />
    <Viewer locale="default" :local-file="file" :base-url="dataUrl" @create="created" />
    <HistoryPanel v-if="history.open && state.ready" />
    <RevisionPanel v-if="revision.open && revision.now && state.ready" />
    <CheckPanel v-if="check.open && state.ready" />
    <CompareFrame v-if="state.compare" :data-url="dataUrl" />
    <SaveDialog />
    <PlotDialog />
    <TableDialog />
    <HatchDialog />
    <LayerStateDialog />
    <AgentRulesDialog />
    <KeysDialog />
    <template v-if="state.ready">
      <DraftBar />
      <QuickProps v-if="quickProps.summary && !state.compare" />
      <SnapMenu v-if="state.snapMenu" />
    </template>
  </template>
</template>
