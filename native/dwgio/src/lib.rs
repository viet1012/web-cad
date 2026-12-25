//! DWG <-> DXF bridge for the browser, on top of acadrust (MPL-2.0).
use acadrust::{DwgReader, DwgWriter, DxfReader, DxfReaderConfiguration, DxfVersion, DxfWriter};
use std::io::Cursor;
use wasm_bindgen::prelude::*;

fn err<E: std::fmt::Display>(e: E) -> JsValue { JsValue::from_str(&e.to_string()) }

fn version(code: &str) -> DxfVersion {
    match code {
        "AC1015" => DxfVersion::AC1015,
        "AC1018" => DxfVersion::AC1018,
        "AC1021" => DxfVersion::AC1021,
        "AC1024" => DxfVersion::AC1024,
        "AC1027" => DxfVersion::AC1027,
        _ => DxfVersion::AC1032,
    }
}

/// DXF bytes to DWG bytes in the wanted version ("AC1015" .. "AC1032").
#[wasm_bindgen]
pub fn dxf_to_dwg(dxf: &[u8], ver: &str) -> Result<Vec<u8>, JsValue> {
    convert_dxf(dxf, ver).map_err(err)
}

pub fn convert_dxf(dxf: &[u8], ver: &str) -> Result<Vec<u8>, String> {
    let cfg = DxfReaderConfiguration { failsafe: true, ..Default::default() };
    let mut doc = DxfReader::from_reader(Cursor::new(dxf.to_vec())).map_err(|e| e.to_string())?
        .with_configuration(cfg).read().map_err(|e| e.to_string())?;
    doc.version = version(ver);
    DwgWriter::write_to_vec(&doc).map_err(|e| e.to_string())
}

/// DWG bytes to DXF bytes.
#[wasm_bindgen]
pub fn dwg_to_dxf(dwg: &[u8]) -> Result<Vec<u8>, JsValue> {
    convert_dwg(dwg).map_err(err)
}

pub fn convert_dwg(dwg: &[u8]) -> Result<Vec<u8>, String> {
    let doc = DwgReader::from_stream(Cursor::new(dwg.to_vec())).read().map_err(|e| e.to_string())?;
    DxfWriter::new(&doc).write_to_vec().map_err(|e| e.to_string())
}
