import { acapOpenDataSourceResult, AcApDocManager, AcApOpenCmd, AcApQNewCmd, AcEdOpenMode, eventBus, getSessionUndo } from '@mlightcad/cad-simple-viewer'
import { ElMessage, ElMessageBox } from 'element-plus'

import { canWriteFiles, FORMATS, hasTarget, saveAgain, saveAs, type SaveFormat, setAutoWrite } from '../io/save'
import { beginRestore, cancelRestore, currentTrack, warnHistory } from '../io/autosave'
import { cleanDxf, dxfToDwg } from '../io/cadWorker'
import { addVersion, history, KIND_LABEL, type Version, versionDxf, when } from '../io/history'
import { baseName, currentDxf, download } from '../io/save'
import { originalFile } from '../io/originals'
import { ACCEPT } from '../io/pdf2cad'
import { type CompareSide, state } from '../state'
import { offer } from './scan'

const nextPaint = () => new Promise(r => setTimeout(r, 30))
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e))

export async function busy<T>(label: string, fn: () => Promise<T>): Promise<T | undefined> {
  state.busy = label
  await nextPaint()
  try {
    return await fn()
  } catch (error) {
    console.error(error)
    ElMessage({ type: 'error', duration: 8000, showClose: true, message: `${label} không thành công: ${reason(error)}` })
    return undefined
  } finally {
    state.busy = ''
  }
}

export async function save() {
  if (!hasTarget()) {
    state.dialog = 'save'
    return
  }
  if (await busy('Lưu bản vẽ', saveAgain)) ElMessage.success(`Đã lưu ${state.fileName}`)
}

/** Nút Undo, Redo sáng hay mờ theo bản vẽ đang mở. */
export function watchUndo() {
  const refresh = () => {
    const db = AcApDocManager.instance.curDocument?.database
    state.canUndo = !!db && getSessionUndo().canUndo(db)
    state.canRedo = !!db && getSessionUndo().canRedo(db)
  }
  eventBus.on('undo-stack-changed', refresh)
  AcApDocManager.instance.events.documentActivated.addEventListener(refresh)
  refresh()
}

/** Còn thay đổi chưa lưu thì hỏi trước khi bỏ bản vẽ đang mở. Trả về true nếu được đi tiếp. */
export async function mayLeave(): Promise<boolean> {
  if (!state.dirty) return true
  const answer = await ElMessageBox.confirm(`"${state.fileName}" có thay đổi chưa lưu.`, 'Lưu trước khi đóng bản vẽ này?', {
    confirmButtonText: 'Lưu',
    cancelButtonText: 'Không lưu',
    distinguishCancelAndClose: true,
    closeOnClickModal: false,
    type: 'warning'
  }).catch((action: string) => action)
  if (answer === 'cancel') return true
  if (answer !== 'confirm') return false
  const direct = hasTarget()
  await save()
  // Chưa có file thì hộp Lưu vừa mở ra; lưu xong người dùng bấm lại.
  return direct && !state.dirty
}

/** Mở một bản vẽ vào khung đang có, y như lệnh Mở của thư viện. */
export const openHere = async (file: File) => acapOpenDataSourceResult({ name: file.name, content: await file.arrayBuffer() })

/** Hộp chọn file của thư viện chỉ nhận DWG, DXF, SVG; hộp này nhận thêm PDF và ảnh scan. */
function pickDrawing() {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = `${ACCEPT},.svg`
  input.onchange = async () => {
    const file = input.files?.[0]
    if (!file) return
    try {
      if (!offer(file)) await openHere(file)
    } catch (e) {
      ElMessage({ type: 'error', duration: 8000, showClose: true, message: reason(e) })
    }
  }
  input.click()
}

/** Đọc PDF bằng bộ đọc có sẵn của thư viện, vào một bản vẽ mới. Chỉ đúng với PDF xuất từ phần mềm CAD. */
export async function importPdfHere(file: File) {
  const app = AcApDocManager.instance
  const { AcApPdfImportConvertor } = await import('@mlightcad/cad-pdf-plugin')
  // Lệnh PDFIMPORT tự mở hộp chọn file; ở đây file đã chọn rồi nên đưa thẳng vào, chỉ lần này.
  const picker = AcApPdfImportConvertor.prototype as unknown as { pickPdfFile: () => Promise<File | undefined> }
  const { pickPdfFile } = picker
  picker.pickPdfFile = async () => {
    picker.pickPdfFile = pickPdfFile
    return file
  }
  try {
    await app.newDocument()
    await app.executeCommandString('pdfimport')
    // Đặt theo tên PDF để lúc lưu khỏi phải gõ lại.
    const track = currentTrack()
    if (track?.dirty) state.fileName = track.name = file.name.replace(/\.pdf$/i, '.dxf')
  } catch (e) {
    console.error(e)
    ElMessage({ type: 'error', duration: 0, showClose: true, message: `Không đọc được "${file.name}": ${reason(e).replace(/\.+$/, '')}. Hãy thử lại bằng dịch vụ pdf2cad.` })
  } finally {
    picker.pickPdfFile = pickPdfFile
  }
}

/** Lệnh Mới, Mở của thư viện thay bản vẽ ngay mà không hỏi, dù gọi từ nút, menu File hay gõ lệnh. */
export function guardLeaving() {
  AcApOpenCmd.prototype.execute = async () => pickDrawing()
  for (const { prototype } of [AcApQNewCmd, AcApOpenCmd]) {
    const { execute } = prototype
    prototype.execute = async function (context) {
      if (await mayLeave()) await execute.call(this, context)
    }
  }
}

/** Bật tự ghi khi chưa có file nào thì hỏi chọn file luôn. */
export function toggleAutoWrite() {
  setAutoWrite(!state.autoWrite)
  if (state.autoWrite && !hasTarget()) state.dialog = 'save'
}
export { canWriteFiles }

export async function saveWith(name: string, format: SaveFormat) {
  const saved = await busy('Lưu bản vẽ', () => saveAs(name, format))
  if (saved) ElMessage.success(`Đã lưu ${saved}`)
  return !!saved
}

export const run = (command: string) => AcApDocManager.instance.sendStringToExecute(command)
export { FORMATS }

export async function createVersion(note: string) {
  const track = currentTrack()
  if (!track) return
  state.busy = 'Tạo mốc'
  try {
    const result = await addVersion(await track.drawing, 'manual', note.trim(), await currentDxf())
    if (result === 'added') ElMessage.success('Đã tạo mốc')
    else ElMessage.info(note.trim() ? 'Bản vẽ chưa đổi, đã ghi chú vào bản mới nhất' : 'Bản vẽ chưa đổi so với bản mới nhất')
    history.open = true
  } catch (error) {
    warnHistory(error)
  } finally {
    state.busy = ''
  }
}

const sideOf = async (v: Version): Promise<CompareSide> => ({
  name: `${baseName(state.fileName)}.dxf`,
  label: `${when(v.time)}${v.note ? `, ${v.note}` : `, ${KIND_LABEL[v.kind].toLowerCase()}`}`,
  data: await versionDxf(v.id)
})
const currentSide = async (): Promise<CompareSide> => ({
  name: `${baseName(state.fileName)}.dxf`,
  label: 'Bản hiện tại',
  data: await cleanDxf(await currentDxf())
})

/** So một bản với bản hiện tại, hoặc hai bản với nhau. Bản cũ luôn nằm bên trái. */
export async function compareVersions(versions: Version[]) {
  await busy('Chuẩn bị so sánh', async () => {
    const [a, b] = [...versions].sort((x, y) => x.time - y.time)
    state.compare = [await sideOf(a), b ? await sideOf(b) : await currentSide()]
  })
}

export function compareWithFile() {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = '.dwg,.dxf'
  input.onchange = () => {
    const file = input.files?.[0]
    if (!file) return
    void busy('Chuẩn bị so sánh', async () => {
      state.compare = [{ name: file.name, label: file.name, data: await file.arrayBuffer() }, await currentSide()]
    })
  }
  input.click()
}

export async function restoreVersion(v: Version) {
  const ok = await ElMessageBox.confirm(
    `Bản vẽ đang mở sẽ trở về nội dung lúc ${when(v.time)}. Trạng thái hiện tại được ghi vào lịch sử trước, nên bạn vẫn quay lại được.`,
    'Khôi phục bản này?',
    { confirmButtonText: 'Khôi phục', cancelButtonText: 'Huỷ' }
  ).catch(() => false)
  if (!ok) return
  await busy('Khôi phục', async () => {
    const track = currentTrack()
    if (!track) return
    const drawing = await track.drawing
    await addVersion(drawing, 'manual', '', await currentDxf())
    const dxf = await versionDxf(v.id)
    const app = AcApDocManager.instance
    const previous = app.curDocument
    beginRestore(drawing, state.fileName)
    const opened = await app.openDocument(`${baseName(state.fileName)}.dxf`, dxf, {
      mode: AcEdOpenMode.Write,
      minimumChunkSize: 1000
    })
    if (!opened) {
      cancelRestore()
      throw new Error('không mở được nội dung của bản này')
    }
    // Nội dung cũ đã nằm trong lịch sử, đóng lại để trả bộ nhớ.
    if (app.curDocument !== previous && app.sessionFor(previous)) await app.closeDocument(previous)
    await addVersion(drawing, 'restore', `Từ bản ${new Date(v.time).toLocaleString('vi-VN')}`, new Blob([dxf]))
  })
}

export async function downloadVersion(v: Version) {
  await busy('Tải về', async () => {
    const stamp = new Date(v.time - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16).replace('T', ' ').replace(':', 'h')
    download(await dxfToDwg(new Blob([await versionDxf(v.id)]), 'AC1032'), `${baseName(state.fileName)} ${stamp}.dwg`)
  })
}

export async function downloadOriginal(id: string) {
  await busy('Tải file gốc', async () => {
    const { name, data } = await originalFile(id)
    download(data, name)
  })
}
