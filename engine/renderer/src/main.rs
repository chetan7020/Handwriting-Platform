mod layout;
mod paper;

use crate::layout::{HEIGHT, WIDTH, paginate};
use krilla::{
    Document as Pdf, color::rgb, geom::Point, page::PageSettings, paint::Fill, text::Font,
};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use sha2::{Digest, Sha256};
use std::{error::Error, fs, io::Read, path::Path, sync::Arc};

type Result<T> = std::result::Result<T, Box<dyn Error>>;

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Document {
    version: u32,
    blocks: Vec<Block>,
}

#[derive(Deserialize, Serialize)]
#[serde(tag = "type", rename_all = "kebab-case", deny_unknown_fields)]
enum Block {
    Paragraph { text: String },
    PageBreak {},
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
struct Style {
    version: u32,
    paper: String,
    ruling: String,
    margin_mm: f32,
    font_size_pt: f32,
    line_height: f32,
    ink_color: String,
    paper_color: String,
    margin_line: bool,
    page_numbers: bool,
    letter_spacing_pt: f32,
    word_spacing_pt: f32,
    paragraph_spacing_pt: f32,
    stylistic_alternates: bool,
    variation: f32,
    seed: u32,
}

impl Default for Style {
    fn default() -> Self {
        Self {
            version: 0,
            paper: "A4".into(),
            ruling: "plain".into(),
            margin_mm: 20.0,
            font_size_pt: 12.0,
            line_height: 1.5,
            ink_color: "#182536".into(),
            paper_color: "#ffffff".into(),
            margin_line: false,
            page_numbers: false,
            letter_spacing_pt: 0.0,
            word_spacing_pt: 0.0,
            paragraph_spacing_pt: 0.0,
            stylistic_alternates: false,
            variation: 0.0,
            seed: 0,
        }
    }
}

impl Style {
    fn ink(&mut self) -> Result<rgb::Color> {
        self.paper_color.make_ascii_lowercase();
        if self.version != 1
            || self.paper != "A4"
            || !matches!(self.ruling.as_str(), "plain" | "ruled")
            || !matches!(self.paper_color.as_str(), "#ffffff" | "#fffdf7")
            || !(0.0..=1.0).contains(&self.variation)
            || !(0.0..=2.0).contains(&self.letter_spacing_pt)
            || !(0.0..=6.0).contains(&self.word_spacing_pt)
            || !(0.0..=24.0).contains(&self.paragraph_spacing_pt)
            || !(5.0..=50.0).contains(&self.margin_mm)
            || !(6.0..=72.0).contains(&self.font_size_pt)
            || !(1.0..=3.0).contains(&self.line_height)
        {
            return Err(
                "expected A4 style version 1 with supported paper options and in-range settings"
                    .into(),
            );
        }

        if self.ink_color.len() != 7
            || !self.ink_color.starts_with('#')
            || !self.ink_color.as_bytes()[1..]
                .iter()
                .all(u8::is_ascii_hexdigit)
        {
            return Err("inkColor must be #RRGGBB".into());
        }

        self.ink_color.make_ascii_lowercase();
        let hex = |start| u8::from_str_radix(&self.ink_color[start..start + 2], 16);
        Ok(rgb::Color::new(hex(1)?, hex(3)?, hex(5)?))
    }
}

fn read_bounded(path: &Path, max: u64) -> Result<Vec<u8>> {
    let mut data = Vec::new();
    fs::File::open(path)?.take(max + 1).read_to_end(&mut data)?;
    if data.len() as u64 > max {
        return Err(format!("{} exceeds {max} bytes", path.display()).into());
    }
    Ok(data)
}

fn read_json<T: DeserializeOwned>(path: &Path, max: u64) -> Result<T> {
    Ok(serde_json::from_slice(&read_bounded(path, max)?)?)
}

fn hash(data: &[u8]) -> String {
    format!("{:x}", Sha256::digest(data))
}

fn render(paths: &[std::ffi::OsString]) -> Result<()> {
    let [document_path, style_path, font_path, pdf_path, layout_path] = paths else {
        return Err(
            "Usage: renderer --health | renderer render DOCUMENT STYLE FONT PDF LAYOUT".into(),
        );
    };
    let mut document: Document = read_json(Path::new(document_path), 1_000_000)?;
    let mut style: Style = read_json(Path::new(style_path), 16_384)?;
    let ink = style.ink()?;
    if document.version != 1 || document.blocks.len() > 1000 {
        return Err("expected document version 1 with at most 1000 paragraphs".into());
    }
    if document
        .blocks
        .iter()
        .filter_map(|block| match block {
            Block::Paragraph { text } => Some(text.encode_utf16().count()),
            Block::PageBreak {} => None,
        })
        .sum::<usize>()
        > 100_000
    {
        return Err("document exceeds 100000 UTF-16 code units".into());
    }
    for block in &mut document.blocks {
        if let Block::Paragraph { text } = block {
            *text = text.replace("\r\n", "\n").replace('\r', "\n");
        }
    }

    let font_bytes = Arc::new(read_bounded(Path::new(font_path), 8_000_000)?);
    let font_hash = hash(&font_bytes);
    let glyph_face = rustybuzz::Face::from_slice(&font_bytes, 0).ok_or("invalid font")?;
    if glyph_face.tables().glyf.is_none()
        || glyph_face.tables().fvar.is_some()
        || glyph_face.glyph_index('?').is_none()
    {
        return Err("expected a static TrueType outline font containing '?'".into());
    }
    if style.stylistic_alternates && !layout::supports_alternates(&glyph_face) {
        return Err("stylisticAlternates requires a Latin OpenType salt feature".into());
    }
    let font = Font::new(font_bytes.clone().into(), 0).ok_or("unsupported PDF font")?;
    // Page numbers are decorations and can use Kalam when a capture lacks digits.
    let footer_fallback = if style.page_numbers
        && ('0'..='9').any(|digit| glyph_face.glyph_index(digit).is_none())
    {
        let bytes = include_bytes!("../../../fixtures/demo/fonts/Kalam-Regular.ttf");
        let face = rustybuzz::Face::from_slice(bytes, 0).ok_or("invalid bundled footer font")?;
        let font = Font::new(Arc::new(bytes.to_vec()).into(), 0)
            .ok_or("unsupported bundled footer font")?;
        Some((font, face))
    } else {
        None
    };
    let (footer_font, footer_face) = footer_fallback
        .as_ref()
        .map_or((&font, &glyph_face), |(font, face)| (font, face));
    let mut layout = paginate(&document, &style, &glyph_face)?;
    layout.document_sha256 = hash(&serde_json::to_vec(&document)?);
    layout.style_sha256 = hash(&serde_json::to_vec(&style)?);
    layout.font_sha256 = font_hash;

    let mut pdf = Pdf::new();
    for page in &layout.pages {
        let mut pdf_page = pdf.start_page_with(PageSettings::new(WIDTH, HEIGHT));
        let mut surface = pdf_page.surface();
        paper::draw(
            &mut surface,
            &page.paper,
            footer_font,
            footer_face,
            layout.margin,
        );
        surface.set_fill(Some(Fill {
            paint: ink.into(),
            ..Default::default()
        }));
        for line in &page.lines {
            if !line.glyphs.is_empty() {
                surface.draw_glyphs(
                    Point::from_xy(line.x, line.baseline),
                    &line.pdf_glyphs,
                    font.clone(),
                    &line.shaped_text,
                    style.font_size_pt,
                    false,
                );
            }
        }
    }

    let bytes = pdf
        .finish()
        .map_err(|error| format!("PDF encoding failed: {error:?}"))?;
    let diagnostics = serde_json::to_vec_pretty(&layout)?;
    fs::write(pdf_path, bytes)?;
    fs::write(layout_path, diagnostics)?;
    for warning in layout.warnings {
        eprintln!(
            "Warning: replaced unsupported character {:?} with '?'",
            warning.character
        );
    }
    Ok(())
}

fn main() {
    let args: Vec<_> = std::env::args_os().skip(1).collect();
    match args.split_first() {
        Some((flag, [])) if flag == "--health" => {
            println!(r#"{{"status":"ok","service":"renderer","milestone":"M0"}}"#);
        }
        Some((command, paths)) if command == "render" => {
            if let Err(error) = render(paths) {
                eprintln!("{error}");
                std::process::exit(2);
            }
        }
        _ => {
            eprintln!("Usage: renderer --health | renderer render DOCUMENT STYLE FONT PDF LAYOUT");
            std::process::exit(2);
        }
    }
}
