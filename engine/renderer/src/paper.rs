use crate::{
    Style,
    layout::{HEIGHT, WIDTH, footer},
};
use krilla::{
    color::rgb,
    geom::{PathBuilder, Point, Rect},
    paint::Fill,
    surface::Surface,
    text::Font,
};
use rustybuzz::Face;
use serde::Serialize;

#[derive(Serialize)]
pub struct Paper {
    color: String,
    rules: Vec<f32>,
    guide_x: Option<f32>,
    number: Option<usize>,
}

impl Paper {
    pub fn new(style: &Style, margin: f32, number: usize) -> Self {
        let mut rules = Vec::new();
        if style.ruling == "ruled" {
            let pitch = (style.font_size_pt * style.line_height).max(12.0);
            let mut y = margin + pitch;
            while y <= HEIGHT - margin - 0.4 {
                rules.push(y);
                y += pitch;
            }
        }
        Self {
            color: style.paper_color.clone(),
            rules,
            guide_x: style.margin_line.then_some(margin - 3.0),
            number: style.page_numbers.then_some(number),
        }
    }
}

fn fill(surface: &mut Surface<'_>, color: rgb::Color) {
    surface.set_fill(Some(Fill {
        paint: color.into(),
        ..Default::default()
    }));
}

fn rectangles(surface: &mut Surface<'_>, rects: impl IntoIterator<Item = Rect>, color: rgb::Color) {
    let mut path = PathBuilder::new();
    for rect in rects {
        path.push_rect(rect);
    }
    if let Some(path) = path.finish() {
        fill(surface, color);
        surface.draw_path(&path);
    }
}

pub fn draw(surface: &mut Surface<'_>, paper: &Paper, font: &Font, face: &Face<'_>, margin: f32) {
    if paper.color == "#fffdf7" {
        rectangles(
            surface,
            Rect::from_xywh(0.0, 0.0, WIDTH, HEIGHT),
            rgb::Color::new(255, 253, 247),
        );
    }
    rectangles(
        surface,
        paper
            .rules
            .iter()
            .filter_map(|&y| Rect::from_xywh(margin, y, WIDTH - 2.0 * margin, 0.4)),
        rgb::Color::new(214, 225, 235),
    );
    if let Some(x) = paper.guide_x {
        rectangles(
            surface,
            Rect::from_xywh(x, margin, 0.5, HEIGHT - 2.0 * margin),
            rgb::Color::new(232, 197, 200),
        );
    }
    if let Some(number) = paper.number {
        let size = (margin * 0.45).min(9.0);
        let line = footer(face, number, size, margin);
        fill(surface, rgb::Color::new(89, 99, 115));
        surface.draw_glyphs(
            Point::from_xy(line.x, line.baseline),
            &line.pdf_glyphs,
            font.clone(),
            &line.shaped_text,
            size,
            true,
        );
    }
}
