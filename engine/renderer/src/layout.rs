use crate::{Block, Document, Result, Style, paper::Paper};
use krilla::text::{GlyphId, KrillaGlyph};
use rustybuzz::{Direction, Face, Feature, UnicodeBuffer, shape, ttf_parser::Tag};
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
    effective_features: EffectiveFeatures,
    pub pages: Vec<Page>,
}

#[derive(Serialize)]
pub struct Warning {
    pub character: char,
}

#[derive(Serialize)]
struct EffectiveFeatures {
    shaping: &'static str,
    random_glyph_alternates: bool,
    stylistic_alternates: bool,
}

#[derive(Serialize)]
pub struct Page {
    pub paper: Paper,
    pub lines: Vec<Line>,
}

#[derive(Serialize)]
pub struct Line {
    pub text: String,
    pub x: f32,
    pub baseline: f32,
    shift_x: f32,
    shift_y: f32,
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

const SALT: Tag = Tag::from_bytes(b"salt");

pub fn supports_alternates(face: &Face<'_>) -> bool {
    let Some(table) = face.tables().gsub else {
        return false;
    };
    table
        .scripts
        .find(Tag::from_bytes(b"latn"))
        .or_else(|| table.scripts.find(Tag::from_bytes(b"DFLT")))
        .and_then(|script| script.default_language)
        .is_some_and(|language| {
            language
                .feature_indices
                .into_iter()
                .chain(language.required_feature)
                .filter_map(|index| table.features.get(index))
                .any(|feature| feature.tag == SALT && !feature.lookup_indices.is_empty())
        })
}

fn shape_line(face: &Face<'_>, text: &str, size: f32, style: &Style) -> ShapedLine {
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
    let alternate = [Feature::new(SALT, 1, ..)];
    let features = if style.stylistic_alternates {
        &alternate[..]
    } else {
        &[]
    };
    let shaped = shape(face, features, buffer);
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
        let mut advance = pos.x_advance as f32 * scale;
        if infos
            .get(i + 1)
            .is_some_and(|next| next.cluster != info.cluster)
        {
            let word_spacing = if shaped_text[cluster..cluster_end]
                .chars()
                .all(char::is_whitespace)
            {
                style.word_spacing_pt
            } else {
                0.0
            };
            advance += (style.letter_spacing_pt + word_spacing) / size;
        }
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
            shift_x: 0.0,
            shift_y: 0.0,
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

pub fn footer(face: &Face<'_>, number: usize, size: f32, margin: f32) -> Line {
    let shaped = shape_line(face, &number.to_string(), size, &Style::default());
    let mut line = shaped.line;
    line.x = WIDTH - margin - shaped.right;
    line.baseline = HEIGHT - margin * 0.5 - (shaped.top + shaped.bottom) * 0.5;
    line
}

// SplitMix64. Use the high 24 bits to map to exactly representable f32 values.
fn sample(seed: u32, index: u64) -> f32 {
    let mut word = u64::from(seed).wrapping_add(index.wrapping_mul(0x9e3779b97f4a7c15));
    word = (word ^ (word >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
    word = (word ^ (word >> 27)).wrapping_mul(0x94d049bb133111eb);
    ((word ^ (word >> 31)) >> 40) as f32 / 16_777_216.0
}

struct Pages<'a> {
    style: &'a Style,
    line_index: u64,
    margin: f32,
    next_top: f32,
    line_height: f32,
    ascent: f32,
    pages: Vec<Page>,
}

impl Pages<'_> {
    fn new_page(&mut self) -> Result<()> {
        if self.pages.len() == MAX_PAGES {
            return Err("document exceeds the 250-page renderer limit".into());
        }
        self.pages.push(Page {
            lines: Vec::new(),
            paper: Paper::new(self.style, self.margin, self.pages.len() + 1),
        });
        self.next_top = self.margin;
        Ok(())
    }

    fn push(&mut self, shaped: ShapedLine) -> Result<()> {
        let ascent = self.ascent.max(-shaped.top);
        let height = ascent + shaped.bottom;
        if height > HEIGHT - 2.0 * self.margin {
            return Err("a shaped line exceeds the available page height".into());
        }
        if self.next_top + height > HEIGHT - self.margin {
            self.new_page()?;
        }
        let mut line = shaped.line;
        let slot_height = height.max(self.line_height);
        let x_room = (WIDTH - 2.0 * self.margin - (shaped.right - shaped.left)).max(0.0);
        let y_room = (slot_height.min(HEIGHT - self.margin - self.next_top) - height).max(0.0);
        let strength = self.style.variation;
        if line.glyphs.iter().any(|glyph| glyph.bounds.is_some()) && strength > 0.0 {
            line.shift_x =
                sample(self.style.seed, self.line_index * 2 + 1) * x_room.min(1.2 * strength);
            line.shift_y =
                sample(self.style.seed, self.line_index * 2 + 2) * y_room.min(1.4 * strength);
        }
        self.line_index += 1;
        line.x = self.margin - shaped.left + line.shift_x;
        line.baseline = self.next_top + ascent + line.shift_y;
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
        self.next_top += slot_height;
        Ok(())
    }

    fn wrap(&mut self, face: &Face<'_>, text: &str, size: f32) -> Result<()> {
        let width = WIDTH - 2.0 * self.margin;
        let mut start = 0;
        let mut current = shape_line(face, "", size, self.style);
        let mut end = 0;
        for word in text.split_inclusive(char::is_whitespace) {
            let offset = end;
            end += word.len();
            if end - start <= MAX_RUN_BYTES {
                let candidate = shape_line(face, &text[start..end], size, self.style);
                if candidate.right - candidate.left <= width {
                    current = candidate;
                    continue;
                }
            }
            if start < offset {
                self.push(current)?;
                start = offset;
                current = shape_line(face, "", size, self.style);
            }

            if word.len() <= MAX_RUN_BYTES {
                let candidate = shape_line(face, word, size, self.style);
                if candidate.right - candidate.left <= width {
                    current = candidate;
                    continue;
                }
            }

            for (index, grapheme) in word.grapheme_indices(true) {
                let at = offset + index;
                let end = at + grapheme.len();
                if end - start <= MAX_RUN_BYTES {
                    let candidate = shape_line(face, &text[start..end], size, self.style);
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
                current = shape_line(face, grapheme, size, self.style);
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
        style,
        line_index: 0,
        margin,
        next_top: margin,
        line_height: style.font_size_pt * style.line_height,
        ascent: f32::from(face.capital_height().unwrap_or_else(|| face.ascender()))
            * style.font_size_pt
            / face.units_per_em() as f32,
        pages: Vec::new(),
    };
    pages.new_page()?;
    let mut missing = BTreeSet::new();
    let mut previous_paragraph = false;
    for block in &document.blocks {
        match block {
            Block::PageBreak {} => {
                pages.new_page()?;
                previous_paragraph = false;
            }
            Block::Paragraph { text } => {
                if previous_paragraph {
                    pages.next_top += style.paragraph_spacing_pt;
                }
                for line in text.split('\n') {
                    missing.extend(
                        line.chars()
                            .filter(|&ch| ch != '\t' && display_character(face, ch) != ch),
                    );
                    pages.wrap(face, line, style.font_size_pt)?;
                }
                previous_paragraph = true;
            }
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
        effective_features: EffectiveFeatures {
            shaping: "Latin OpenType defaults from the supplied font",
            random_glyph_alternates: false,
            stylistic_alternates: style.stylistic_alternates,
        },
    })
}
