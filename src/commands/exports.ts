import {
  AcApConvertToDxfCmd,
  type AcApContext,
  AcApDocManager,
  AcApRasterImageConvertor,
  AcEdCommand,
  type AcTrView2d
} from '@mlightcad/cad-simple-viewer'
import { AcDbRenderingCache } from '@mlightcad/data-model'
import { SRGBColorSpace, type Texture } from 'three'

import { downloadDxf } from '../io/save'
import { layerRule, type Shape, straighten } from '../io/svgRules'

/** Xuất SVG: bỏ những gì đang ẩn và giữ chữ nằm ngang. */
export async function exportSvg(context: AcApContext) {
  const { AcApSvgConvertor } = await import('@mlightcad/cad-svg-plugin')
  const convertor = new AcApSvgConvertor()
  const configure = convertor.configureRenderer
  let restore = () => {}
  convertor.configureRenderer = function (renderer, ctx) {
    configure.call(this, renderer, ctx)
    const { mtext } = renderer
    renderer.mtext = function (text, ...rest) {
      return mtext.call(this, straighten(text), ...rest)
    }
    let proto = renderer.group([]) as unknown as Shape
    while (!Object.hasOwn(proto, 'renderSvg')) proto = Object.getPrototypeOf(proto)
    const { renderSvg } = proto
    const rule = layerRule(ctx.doc.database)
    let layer: string | undefined
    proto.renderSvg = function () {
      const { shown, inner } = rule(this, layer)
      if (!shown) return ''
      const outer = layer
      layer = inner
      try {
        return renderSvg.call(this)
      } finally {
        layer = outer
      }
    }
    restore = () => (proto.renderSvg = renderSvg)
  }
  try {
    await convertor.convert(context)
  } finally {
    restore()
    // Hình block vừa dựng cho SVG còn nằm trong bộ nhớ chung; để lại thì block chèn sau đó không hiện lên màn hình.
    AcDbRenderingCache.instance.clear()
  }
}

export class SvgCmd extends AcEdCommand {
  async execute(context: AcApContext) {
    const { busy } = await import('../ui/actions')
    await busy('Xuất SVG', () => exportSvg(context))
  }
}

type Capture = (bounds?: unknown, longSide?: number) => Promise<unknown>

/** Sửa các lệnh xuất có sẵn của thư viện, dù gọi từ menu File hay gõ lệnh. */
export function installExports() {
  // Bản gốc ghi thẳng DXF chưa làm sạch, phần mềm khác không mở được.
  AcApConvertToDxfCmd.prototype.execute = async () => {
    const { busy } = await import('../ui/actions')
    await busy('Xuất DXF', downloadDxf)
  }

  const image = AcApRasterImageConvertor.prototype as unknown as { captureEncoded: Capture }
  const { captureEncoded } = image
  image.captureEncoded = async function (bounds, longSide) {
    const view = AcApDocManager.instance.curView as AcTrView2d
    await view.waitUntilIdle()
    const renderer = view.renderer.internalRenderer
    const { setRenderTarget } = renderer
    // Three.js chỉ đổi màu sang sRGB khi vẽ ra màn hình; ảnh xuất ra file cũng cần, nếu không màu bị tối.
    renderer.setRenderTarget = function (target, ...rest) {
      if (target?.stencilBuffer) {
        ;(target.texture as Texture).colorSpace = SRGBColorSpace
        Object.assign(target, { isXRRenderTarget: true })
      }
      setRenderTarget.call(this, target, ...rest)
    }
    try {
      // Card đồ hoạ không vẽ được ảnh lớn hơn mức này, cố thì ra ảnh trống.
      return await captureEncoded.call(this, bounds, longSide && Math.min(longSide, renderer.capabilities.maxTextureSize))
    } finally {
      renderer.setRenderTarget = setRenderTarget
    }
  }
}
