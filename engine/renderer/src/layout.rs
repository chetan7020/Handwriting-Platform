use crate::{Document, Paragraph, Result, Style};
use krilla::text::{GlyphId, KrillaGlyph};
use rustybuzz::{Direction, Face, UnicodeBuffer, shape};
use serde::Serialize;
use std::collections::BTreeSet;
use unicode_script::{Script, UnicodeScript};
use unicode_segmentation::UnicodeSegmentation;

pub const WIDTH: f32 = 210.0 * 72.0 / 25.4;
pub const HEIGHT: f32 = 297.0 * 72.0 / 25.4;
const MAX_PAGES: usize = 250;
const MAX_RUN_BYTES: usize = 2048;

#[derive(Serialize)]
pub struct Layout {
    pub units: &'static str,
    pub renderer: &'static str,
    pub width: f32,
    pub height: f32,
    pub margin: f32,
    pub document_sha256: String,
    pub style_sha256: String,
    pub font_sha256: String,
    pub warnings: Vec<Warning>,
    pub pages: Vec<Page>,
}

#[derive(Serialize)]
pub struct Warning {
    pub character: char,
}

#[derive(Serialize, Default)]
pub struct Page {
    pub lines: Vec<Line>,
}

#[derive(Serialize)]
pub struct Line {
    pub text: String,
    pub x: f32,
    pub baseline: f32,
    pub glyphs: Vec<Glyph>,
    #[serde(skip)]
    pub shaped_text: String,
    #[serde(skip)]
    pub pdf_glyphs: Vec<KrillaGlyph>,
}

#[derive(Serialize)]
pub struct Glyph {
    id: u32,
    cluster: usize,
    x: f32,
    y: f32,
    advance: f32,
    x_offset: f32,
    y_offset: f32,
    bounds: Option<[f32; 4]>,
}

struct ShapedLine {
    line: Line,
    left: f32,
    right: f32,
    top: f32,
    bottom: f32,
}

fn display_character(face: &Face<'_>, ch: char) -> char {
    if ch == '\t' {
        return ' ';
    }
    if !ch.is_control()
        && matches!(
            ch.script(),
            Script::Latin | Script::Common | Script::Inherited
        )
        && face.glyph_index(ch).is_some()
    {
        ch
    } else {
        '?'
    }
}

fn shape_line(face: &Face<'_>, text: &str, size: f32) -> ShapedLine {
    let mut shaped_text = String::new();
    let mut source_offsets = Vec::new();
    for (offset, ch) in text.char_indices() {
        let display = display_character(face, ch);
        source_offsets.resize(shaped_text.len() + display.len_utf8(), offset);
        shaped_text.push(display);
    }
    let mut buffer = UnicodeBuffer::new();
    buffer.push_str(&shaped_text);
    buffer.set_direction(Direction::LeftToRight);
    buffer.set_script(rustybuzz::script::LATIN);
    let shaped = shape(face, &[], buffer);
    let infos = shaped.glyph_infos();
    let scale = 1.0 / face.units_per_em() as f32;
    let mut glyphs = Vec::with_capacity(infos.len());
    let mut pdf_glyphs = Vec::with_capacity(infos.len());
    let mut pen = 0.0_f32;
    let (mut left, mut right, mut top, mut bottom) = (0.0_f32, 0.0_f32, 0.0_f32, 0.0_f32);
    let mut cluster_end = shaped_text.len();
    for i in (0..infos.len()).rev() {
        let info = infos[i];
        let pos = shaped.glyph_positions()[i];
        let cluster = info.cluster as usize;
        if let Some(next) = infos.get(i + 1).filter(|next| next.cluster != info.cluster) {
            cluster_end = next.cluster as usize;
        }
        let advance = pos.x_advance as f32 * scale;
        let x_offset = pos.x_offset as f32 * scale;
        let y_offset = pos.y_offset as f32 * scale;
        pdf_glyphs.push(KrillaGlyph::new(
            GlyphId::new(info.glyph_id),
            advance,
            x_offset,
            y_offset,
            0.0,
            cluster..cluster_end,
            None,
        ));
        glyphs.push(Glyph {
            id: info.glyph_id,
            cluster: source_offsets[cluster],
            x: 0.0,
            y: -y_offset * size,
            advance: advance * size,
            x_offset: x_offset * size,
            y_offset: -y_offset * size,
            bounds: None,
        });
    }
    glyphs.reverse();
    pdf_glyphs.reverse();
    for glyph in &mut glyphs {
        glyph.x = pen + glyph.x_offset;
        if let Some(b) = face.glyph_bounding_box(rustybuzz::ttf_parser::GlyphId(glyph.id as u16)) {
            let units = scale * size;
            let bounds = [
                glyph.x + f32::from(b.x_min) * units,
                glyph.y - f32::from(b.y_max) * units,
                glyph.x + f32::from(b.x_max) * units,
                glyph.y - f32::from(b.y_min) * units,
            ];
            left = left.min(bounds[0]);
            top = top.min(bounds[1]);
            right = right.max(bounds[2]);
            bottom = bottom.max(bounds[3]);
            glyph.bounds = Some(bounds);
        }
        pen += glyph.advance;
    }
    ShapedLine {
        line: Line {
            text: text.into(),
            x: 0.0,
            baseline: 0.0,
            glyphs,
            shaped_text,
            pdf_glyphs,
        },
        left,
        right: right.max(pen),
        top,
        bottom,
    }
}

struct Pages {
    margin: f32,
    next_top: f32,
    line_height: f32,
    ascent: f32,
    pages: Vec<Page>,
}

impl Pages {
    fn push(&mut self, shaped: ShapedLine) -> Result<()> {
        let ascent = self.ascent.max(-shaped.top);
        let height = ascent + shaped.bottom;
        if height > HEIGHT - 2.0 * self.margin {
            return Err("a shaped line exceeds the available page height".into());
        }
        if self.next_top + height > HEIGHT - self.margin {
            if self.pages.len() == MAX_PAGES {
                return Err("document exceeds the 250-page renderer limit".into());
            }
            self.pages.push(Page::default());
            self.next_top = self.margin;
        }
        let mut line = shaped.line;
        line.x = self.margin - shaped.left;
        line.baseline = self.next_top + ascent;
        for glyph in &mut line.glyphs {
            glyph.x += line.x;
            glyph.y += line.baseline;
            if let Some(bounds) = &mut glyph.bounds {
                bounds[0] += line.x;
                bounds[1] += line.baseline;
                bounds[2] += line.x;
                bounds[3] += line.baseline;
            }
        }
        self.pages.last_mut().unwrap().lines.push(line);
        self.next_top += height.max(self.line_height);
        Ok(())
    }

    fn wrap(&mut self, face: &Face<'_>, text: &str, size: f32) -> Result<()> {
        let width = WIDTH - 2.0 * self.margin;
        let mut start = 0;
        let mut current = shape_line(face, "", size);
        let mut end = 0;
        for word in text.split_inclusive(char::is_whitespace) {
            let offset = end;
            end += word.len();
            if end - start <= MAX_RUN_BYTES {
                let candidate = shape_line(face, &text[start..end], size);
                if candidate.right - candidate.left <= width {
                    current = candidate;
                    continue;
                }
            }
            if start < offset {
                self.push(current)?;
                start = offset;
                current = shape_line(face, "", size);
            }

            if word.len() <= MAX_RUN_BYTES {
                let candidate = shape_line(face, word, size);
                if candidate.right - candidate.left <= width {
                    current = candidate;
                    continue;
                }
            }

            for (index, grapheme) in word.grapheme_indices(true) {
                let at = offset + index;
                let end = at + grapheme.len();
                if end - start <= MAX_RUN_BYTES {
                    let candidate = shape_line(face, &text[start..end], size);
                    if candidate.right - candidate.left <= width {
                        current = candidate;
                        continue;
                    }
                }
                if start < at {
                    self.push(current)?;
                }
                if grapheme.len() > MAX_RUN_BYTES {
                    return Err("a grapheme exceeds the renderer limit".into());
                }
                current = shape_line(face, grapheme, size);
                start = at;
                if current.right - current.left > width {
                    return Err("a shaped grapheme exceeds the available line width".into());
                }
            }
        }
        self.push(current)
    }
}

pub fn paginate(document: &Document, style: &Style, face: &Face<'_>) -> Result<Layout> {
    let margin = style.margin_mm * 72.0 / 25.4;
    let mut pages = Pages {
        margin,
        next_top: margin,
        line_height: style.font_size_pt * style.line_height,
        ascent: f32::from(face.capital_height().unwrap_or_else(|| face.ascender()))
            * style.font_size_pt
            / face.units_per_em() as f32,
        pages: vec![Page::default()],
    };
    let mut missing = BTreeSet::new();
    for Paragraph::Paragraph { text } in &document.blocks {
        for line in text.split('\n') {
            missing.extend(
                line.chars()
                    .filter(|&ch| ch != '\t' && display_character(face, ch) != ch),
            );
            pages.wrap(face, line, style.font_size_pt)?;
        }
    }
    Ok(Layout {
        units: "pt",
        renderer: concat!("renderer/", env!("CARGO_PKG_VERSION")),
        width: WIDTH,
        height: HEIGHT,
        margin,
        document_sha256: String::new(),
        style_sha256: String::new(),
        font_sha256: String::new(),
        warnings: missing
            .into_iter()
            .map(|character| Warning { character })
            .collect(),
        pages: pages.pages,
    })
}
