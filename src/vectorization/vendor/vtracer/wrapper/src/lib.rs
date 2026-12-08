//! Thin wasm-bindgen wrapper around the `vtracer` crate (v1.0.0, MIT / Apache-2.0).
//!
//! Input: tightly packed RGBA8 pixels (row-major, width*height*4 bytes).
//! Output: an SVG document string (vtracer's own writer output).
//!
//! Alpha handling (the point of this wrapper):
//! * Pixels with alpha < 128 are background; the rest are opaque (alpha forced 255),
//!   so semi-transparent fringe pixels never leak arbitrary RGB into the trace.
//! * Colour modes: background pixels are painted with a key colour that no opaque
//!   pixel is close to, so they cluster as their own region instead of merging with
//!   a neighbour. Binary mode: background pixels become white (never foreground).
//! * Knock-out: after segmentation every paint layer's mask is clipped to opaque
//!   pixels, and layers left empty are dropped. Vtracer's stacked layers are solid
//!   (holes not punched), so without this a parent colour would fill the
//!   transparent area. Result: no background shape, no full-canvas path.
//! * vtracer's own keying is only used when enough sampled rows are transparent;
//!   this wrapper does not depend on that heuristic.

use serde::Deserialize;
use vtracer::frontend::Frontend;
use vtracer::ir::{RegionMask, Segmentation};
use vtracer::progress::Ctx;
use vtracer::{Clustering, Color, ColorImage, Config, Error, FitMode, Hierarchical};
use wasm_bindgen::prelude::*;

/// Alpha below this is background.
const ALPHA_CUT: u8 = 128;
/// Minimum L-inf distance between the chosen key colour and every opaque colour.
const KEY_MIN_SEP: i32 = 24;

#[derive(Deserialize, Default)]
#[serde(default)]
struct Opts {
    /// "color" (default) or "binary" (black/white line art).
    colormode: Option<String>,
    /// Overrides colormode: "color-cluster" | "binary" | "watershed".
    clustering: Option<String>,
    /// "stacked" (default) | "cutout".
    hierarchical: Option<String>,
    /// "spline" (default) | "polygon" | "pixel".
    mode: Option<String>,
    filter_speckle: Option<usize>,
    color_precision: Option<i32>,
    layer_difference: Option<i32>,
    corner_threshold: Option<i32>,
    length_threshold: Option<f64>,
    max_iterations: Option<usize>,
    splice_threshold: Option<i32>,
    simplify: Option<f64>,
    path_precision: Option<u32>,
    optimize: Option<u8>,
    binary_threshold: Option<u8>,
    binary_adaptive: Option<bool>,
    max_colors: Option<usize>,
    watershed_detail: Option<u32>,
}

fn build_config(o: &Opts) -> Result<Config, String> {
    let mut c = Config::default();
    if let Some(cm) = o.colormode.as_deref() {
        c.clustering = match cm {
            "color" => Clustering::ColorCluster,
            "binary" => Clustering::Binary,
            other => return Err(format!("unknown colormode {other}")),
        };
    }
    if let Some(cl) = o.clustering.as_deref() {
        c.clustering = match cl {
            "color-cluster" | "color" => Clustering::ColorCluster,
            "binary" | "bw" => Clustering::Binary,
            "watershed" => Clustering::Watershed,
            other => return Err(format!("unknown clustering {other}")),
        };
    }
    if let Some(h) = o.hierarchical.as_deref() {
        c.hierarchical = match h {
            "stacked" => Hierarchical::Stacked,
            "cutout" => Hierarchical::Cutout,
            other => return Err(format!("unknown hierarchical {other}")),
        };
    }
    if let Some(m) = o.mode.as_deref() {
        c.mode = match m {
            "spline" => FitMode::Spline,
            "polygon" => FitMode::Polygon,
            "pixel" | "none" => FitMode::Pixel,
            other => return Err(format!("unknown mode {other}")),
        };
    }
    if let Some(v) = o.filter_speckle { c.filter_speckle = v; }
    if let Some(v) = o.color_precision { c.color_precision = v.clamp(1, 8); }
    if let Some(v) = o.layer_difference { c.layer_difference = v.clamp(0, 255); }
    if let Some(v) = o.corner_threshold { c.corner_threshold = v; }
    if let Some(v) = o.length_threshold { c.length_threshold = v; }
    if let Some(v) = o.max_iterations { c.max_iterations = v; }
    if let Some(v) = o.splice_threshold { c.splice_threshold = v; }
    if let Some(v) = o.simplify { c.simplify = if v > 0.0 { Some(v) } else { None }; }
    if let Some(v) = o.path_precision { c.path_precision = Some(v); }
    if let Some(v) = o.optimize { c.optimize = v.min(2); }
    if let Some(v) = o.binary_threshold { c.binary_threshold = v; }
    if let Some(v) = o.binary_adaptive { c.binary_adaptive = v; }
    if let Some(v) = o.max_colors { c.max_colors = Some(v.max(1)); }
    if let Some(v) = o.watershed_detail { c.watershed_detail = v; }
    Ok(c)
}

/// A traced layer whose colour is within this L-inf distance of the key counts as background.
const KEY_DROP_TOL: i32 = 8;

fn is_key_color(c: Color, k: [u8; 3]) -> bool {
    (c.r as i32 - k[0] as i32)
        .abs()
        .max((c.g as i32 - k[1] as i32).abs())
        .max((c.b as i32 - k[2] as i32).abs())
        <= KEY_DROP_TOL
}

/// Pick a colour that no opaque pixel is close to (L-inf >= KEY_MIN_SEP).
/// Tries a coarse RGB grid first, then finer grids.
fn choose_key(img: &ColorImage) -> Option<[u8; 3]> {
    use std::collections::HashSet;
    let mut uniq: HashSet<[u8; 3]> = HashSet::new();
    for px in img.pixels.chunks_exact(4) {
        if px[3] == 255 {
            uniq.insert([px[0], px[1], px[2]]);
        }
    }
    let colors: Vec<[u8; 3]> = uniq.into_iter().collect();
    for step in [51usize, 17, 5] {
        for r in (0..=255usize).step_by(step) {
            for g in (0..=255usize).step_by(step) {
                for b in (0..=255usize).step_by(step) {
                    let k = [r as u8, g as u8, b as u8];
                    let clear = colors.iter().all(|c| {
                        let d = (c[0] as i32 - k[0] as i32)
                            .abs()
                            .max((c[1] as i32 - k[1] as i32).abs())
                            .max((c[2] as i32 - k[2] as i32).abs());
                        d >= KEY_MIN_SEP
                    });
                    if clear {
                        return Some(k);
                    }
                }
            }
        }
    }
    None
}

/// Wraps the configured frontend with background handling (see module docs).
struct BgFrontend {
    inner: Box<dyn Frontend>,
    /// Key colour for colour modes; `None` for binary (background is white already).
    key: Option<[u8; 3]>,
    /// Per-pixel opacity of the source (row-major, canvas size).
    opaque: Vec<bool>,
    width: usize,
    height: usize,
}

impl BgFrontend {
    fn input(&self, img: &ColorImage) -> ColorImage {
        let mut out = img.clone();
        for px in out.pixels.chunks_exact_mut(4) {
            if px[3] == 0 {
                if let Some(k) = self.key {
                    px[0] = k[0];
                    px[1] = k[1];
                    px[2] = k[2];
                }
            }
            px[3] = 255;
        }
        out
    }

    /// Drop key-coloured layers (they own only background pixels; their solid
    /// masks also cover opaque children, which are separate layers painted above),
    /// clip every remaining layer to opaque pixels, and drop layers left empty.
    fn knockout(&self, seg: &mut Segmentation) {
        if let Some(k) = self.key {
            seg.layers.retain(|l| !is_key_color(l.paint.color(), k));
        }
        let (w, h) = (self.width as i32, self.height as i32);
        for layer in seg.layers.iter_mut() {
            let RegionMask { image, offset } = &mut layer.mask;
            for y in 0..image.height {
                for x in 0..image.width {
                    if !image.get_pixel(x, y) {
                        continue;
                    }
                    let cx = offset.x + x as i32;
                    let cy = offset.y + y as i32;
                    let keep = cx >= 0
                        && cy >= 0
                        && cx < w
                        && cy < h
                        && self.opaque[cy as usize * self.width + cx as usize];
                    if !keep {
                        image.set_pixel(x, y, false);
                    }
                }
            }
        }
        seg.layers.retain(|l| l.mask.area() > 0);
    }
}

impl Frontend for BgFrontend {
    fn segment(&self, img: &ColorImage) -> Result<Segmentation, Error> {
        let mut seg = self.inner.segment(&self.input(img))?;
        self.knockout(&mut seg);
        Ok(seg)
    }

    fn segment_with(&self, img: &ColorImage, ctx: &mut Ctx) -> Result<Segmentation, Error> {
        let mut seg = self.inner.segment_with(&self.input(img), ctx)?;
        self.knockout(&mut seg);
        Ok(seg)
    }
}

/// Build the pipeline and the normalised input image for `rgba`.
fn prepare(rgba: &[u8], w: usize, h: usize, config: &Config) -> Result<(vtracer::Pipeline, ColorImage), String> {
    let mut img = ColorImage { pixels: rgba.to_vec(), width: w, height: h };
    let opaque: Vec<bool> = img.pixels.chunks_exact(4).map(|p| p[3] >= ALPHA_CUT).collect();
    let has_bg = opaque.iter().any(|o| !o);
    for (px, o) in img.pixels.chunks_exact_mut(4).zip(opaque.iter()) {
        if *o {
            px[3] = 255;
        } else {
            px.copy_from_slice(&[0, 0, 0, 0]);
        }
    }

    let mut pipeline = config.build().map_err(|e| e.to_string())?;
    if has_bg {
        let key = if config.clustering == Clustering::Binary {
            None
        } else {
            Some(choose_key(&img).ok_or("no unused key colour for transparent background")?)
        };
        // Move the real frontend into the wrapper and swap the wrapper in.
        let inner = std::mem::replace(&mut pipeline.frontend, Box::new(NoFrontend));
        pipeline.frontend = Box::new(BgFrontend { inner, key, opaque, width: w, height: h });
    }
    Ok((pipeline, img))
}

/// Placeholder used only while the real frontend is moved into the wrapper.
struct NoFrontend;
impl Frontend for NoFrontend {
    fn segment(&self, _img: &ColorImage) -> Result<Segmentation, Error> {
        Err(Error::Other("internal: placeholder frontend".into()))
    }
}

/// Pure-Rust core (also used by the native tests and the CLI example).
pub fn trace_rgba(rgba: &[u8], width: u32, height: u32, cfg_json: &str) -> Result<String, String> {
    let (w, h) = (width as usize, height as usize);
    if w == 0 || h == 0 {
        return Err("empty image".into());
    }
    if rgba.len() != w * h * 4 {
        return Err(format!(
            "rgba length {} does not match {}x{}x4 = {}",
            rgba.len(),
            w,
            h,
            w * h * 4
        ));
    }
    let opts: Opts = if cfg_json.trim().is_empty() {
        Opts::default()
    } else {
        serde_json::from_str(cfg_json).map_err(|e| format!("bad cfg json: {e}"))?
    };
    let config = build_config(&opts)?;
    let (pipeline, img) = prepare(rgba, w, h, &config)?;
    pipeline.to_svg(&img).map_err(|e| e.to_string())
}

/// Trace RGBA pixels to an SVG string. Throws a JS error on invalid input.
#[wasm_bindgen]
pub fn trace(rgba: &[u8], width: u32, height: u32, cfg_json: &str) -> Result<String, JsError> {
    trace_rgba(rgba, width, height, cfg_json).map_err(|e| JsError::new(&e))
}

/// Crate version, for provenance.
#[wasm_bindgen]
pub fn version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn corner_transparency_is_not_filled() {
        // 96x96, blue rectangle with a fully transparent 20px top band.
        let (w, h) = (96usize, 96usize);
        let mut v = vec![0u8; w * h * 4];
        for y in 20..h {
            for x in 0..w {
                let i = (y * w + x) * 4;
                v[i..i + 4].copy_from_slice(&[20, 80, 200, 255]);
            }
        }
        let svg = trace_rgba(&v, w as u32, h as u32, "{}").unwrap();
        assert!(svg.matches("<path").count() >= 1, "{svg}");
        // The blue must not cover the transparent band (y < 20).
        assert!(!svg.contains("M0,0") && !svg.contains("M0 0"), "{svg}");
    }
}
