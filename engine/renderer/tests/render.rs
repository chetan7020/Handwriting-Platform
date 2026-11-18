use serde_json::{Value, json};
use std::{
    fs,
    path::PathBuf,
    process::Command,
    sync::atomic::{AtomicUsize, Ordering},
};

const DEMO: &str = include_str!("../../../fixtures/demo/sample-note.txt");
static NEXT: AtomicUsize = AtomicUsize::new(0);

struct Run(PathBuf);

impl Run {
    fn new() -> Self {
        let dir = std::env::temp_dir().join(format!(
            "handwriting-test-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir(&dir).unwrap();
        Self(dir)
    }

    fn render(&self, blocks: &[&str], style: Value) -> Value {
        let document = json!({"version":1,"blocks":blocks.iter().map(|text| json!({"type":"paragraph","text":text})).collect::<Vec<_>>()});
        self.render_document(document, style)
    }

    fn render_document(&self, document: Value, style: Value) -> Value {
        fs::write(self.0.join("doc.json"), document.to_string()).unwrap();
        fs::write(self.0.join("style.json"), style.to_string()).unwrap();
        let font = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../../fixtures/demo/fonts/Kalam-Regular.ttf");
        let out = Command::new(env!("CARGO_BIN_EXE_renderer"))
            .current_dir(&self.0)
            .args(["render", "doc.json", "style.json"])
            .arg(font)
            .args(["out.pdf", "layout.json"])
            .output()
            .unwrap();
        assert!(
            out.status.success(),
            "{}",
            String::from_utf8_lossy(&out.stderr)
        );
        assert!(
            fs::read(self.0.join("out.pdf"))
                .unwrap()
                .starts_with(b"%PDF-")
        );
        serde_json::from_slice(&fs::read(self.0.join("layout.json")).unwrap()).unwrap()
    }
}

impl Drop for Run {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[test]
fn paginates_a4_and_keeps_ink_within_margins() {
    let run = Run::new();
    let note = DEMO.repeat(5);
    let long = "W".repeat(600);
    let layout = run.render(&[&note, &long], json!({"version":1,"fontSizePt":20}));
    let pages = layout["pages"].as_array().unwrap();
    assert!(pages.len() >= 3);
    assert_eq!(layout["units"], "pt");
    assert!((layout["width"].as_f64().unwrap() - 595.276).abs() < 0.01);
    assert!((layout["height"].as_f64().unwrap() - 841.89).abs() < 0.01);
    let margin = layout["margin"].as_f64().unwrap();
    let mut joined = String::new();
    let mut inked = 0;
    for page in pages {
        for line in page["lines"].as_array().unwrap() {
            joined.push_str(line["text"].as_str().unwrap());
            for glyph in line["glyphs"].as_array().unwrap() {
                if let Some(b) = glyph["bounds"].as_array() {
                    let b = b.iter().map(|v| v.as_f64().unwrap()).collect::<Vec<_>>();
                    assert!(b[0] >= margin - 0.001 && b[1] >= margin - 0.001);
                    assert!(b[2] <= layout["width"].as_f64().unwrap() - margin + 0.001);
                    assert!(b[3] <= layout["height"].as_f64().unwrap() - margin + 0.001);
                    inked += 1;
                }
            }
        }
    }
    assert!(inked > 600);
    assert_eq!(joined, format!("{note}{long}").replace(['\r', '\n'], ""));
}

#[test]
fn preserves_explicit_lines_and_reports_missing_glyphs_deterministically() {
    let run = Run::new();
    let blocks = ["Office, AV!\r\n\nCafé 🦀", "Second paragraph."];
    let style = json!({"version":1, "seed":42});
    let layout = run.render(&blocks, style.clone());
    assert_eq!(layout, run.render(&blocks, style));
    assert_eq!(
        layout["font_sha256"],
        "57cecb63d4608019371954274ae1d8c397764debd5b19d4a33c1efa4dc923c0b"
    );
    assert_eq!(layout["document_sha256"].as_str().unwrap().len(), 64);
    assert_eq!(layout["style_sha256"].as_str().unwrap().len(), 64);
    assert_eq!(layout["warnings"][0]["character"], "🦀");
    let lines = layout["pages"][0]["lines"].as_array().unwrap();
    assert_eq!(
        lines
            .iter()
            .map(|l| l["text"].as_str().unwrap())
            .collect::<Vec<_>>(),
        ["Office, AV!", "", "Café 🦀", "Second paragraph."]
    );
    let glyphs = lines[0]["glyphs"].as_array().unwrap();
    // Kalam's Latin fi ligature maps both source bytes to the cluster at byte 2.
    assert_eq!(
        glyphs
            .iter()
            .map(|g| g["cluster"].as_u64().unwrap())
            .collect::<Vec<_>>(),
        [0, 1, 2, 4, 5, 6, 7, 8, 9, 10]
    );
    assert_eq!(glyphs[0]["cluster"], 0);
    assert!(glyphs[0]["advance"].as_f64().unwrap() > 0.0);
    assert!(glyphs[0]["id"].as_u64().unwrap() > 0);
}

#[test]
fn empty_document_is_one_blank_page() {
    let layout = Run::new().render(&[], json!({"version":1}));
    assert_eq!(layout["pages"].as_array().unwrap().len(), 1);
    assert_eq!(layout["pages"][0]["lines"], json!([]));
}

#[test]
fn explicit_breaks_and_whitespace_have_stable_page_order() {
    let run = Run::new();
    let render = |newline: &str| {
        run.render_document(
            json!({"version":1,"blocks":[
                {"type":"page-break"},
                {"type":"paragraph","text":format!("  Hi{newline}{newline}\tFine")},
                {"type":"page-break"},
                {"type":"page-break"},
                {"type":"paragraph","text":"Last"},
                {"type":"page-break"}
            ]}),
            json!({"version":1,"ruling":"ruled","marginLine":true,"pageNumbers":true}),
        )
    };
    let layout = render("\r\n");
    assert_eq!(layout, render("\n"));
    let pages = layout["pages"].as_array().unwrap();
    assert_eq!(pages.len(), 5);
    assert_eq!(pages[0]["lines"], json!([]));
    assert_eq!(pages[1]["lines"][0]["text"], "  Hi");
    assert_eq!(pages[1]["lines"][1]["text"], "");
    assert_eq!(pages[1]["lines"][2]["text"], "\tFine");
    assert_eq!(pages[2]["lines"], json!([]));
    assert_eq!(pages[3]["lines"][0]["text"], "Last");
    assert_eq!(pages[4]["lines"], json!([]));
    for (index, page) in pages.iter().enumerate() {
        assert_eq!(page["paper"]["number"], index + 1);
        assert!(!page["paper"]["rules"].as_array().unwrap().is_empty());
        assert!(page["paper"]["guide_x"].as_f64().unwrap() < layout["margin"].as_f64().unwrap());
    }
}

#[test]
fn seeded_variation_keeps_ink_inside_line_slots_and_clusters_unchanged() {
    let run = Run::new();
    let text = format!("Office fits. Café!\nAgjp ffll\n{}", "W".repeat(120));
    for (margin, size, line_height) in [(5, 6, 1.0), (20, 20, 1.75), (50, 72, 3.0)] {
        let render = |seed, variation, spacing| {
            run.render(&[&text], json!({
            "version":1,"seed":seed,"variation":variation,"marginMm":margin,
            "fontSizePt":size,"lineHeight":line_height,"letterSpacingPt":spacing,"wordSpacingPt":2
        }))
        };
        let first = render(3, 1, 2);
        let second = render(7, 1, 2);
        let fixed = render(3, 0, 2);
        assert_eq!(first, render(3, 1, 2));
        assert_eq!(fixed["pages"], render(7, 0, 2)["pages"]);
        assert_ne!(first["pages"], second["pages"]);
        let geometry = |value: &Value| {
            value["pages"]
                .as_array()
                .unwrap()
                .iter()
                .flat_map(|p| p["lines"].as_array().unwrap())
                .map(|l| {
                    (
                        l["text"].clone(),
                        l["glyphs"]
                            .as_array()
                            .unwrap()
                            .iter()
                            .map(|g| (g["id"].clone(), g["cluster"].clone(), g["advance"].clone()))
                            .collect::<Vec<_>>(),
                    )
                })
                .collect::<Vec<_>>()
        };
        assert_eq!(geometry(&first), geometry(&fixed));
        assert!(
            fixed["pages"][0]["lines"][0]["glyphs"][0]["advance"]
                .as_f64()
                .unwrap()
                > render(3, 0, 0)["pages"][0]["lines"][0]["glyphs"][0]["advance"]
                    .as_f64()
                    .unwrap()
        );
        let margin = first["margin"].as_f64().unwrap();
        for page in first["pages"].as_array().unwrap() {
            let mut previous_bottom = margin;
            for line in page["lines"].as_array().unwrap() {
                let mut bottom: f64 = previous_bottom;
                for glyph in line["glyphs"].as_array().unwrap() {
                    if let Some(bounds) = glyph["bounds"].as_array() {
                        let b = |i: usize| bounds[i].as_f64().unwrap();
                        assert!(b(0) >= margin - 0.001 && b(1) >= previous_bottom - 0.001);
                        assert!(b(2) <= first["width"].as_f64().unwrap() - margin + 0.001);
                        assert!(b(3) <= first["height"].as_f64().unwrap() - margin + 0.001);
                        bottom = bottom.max(b(3));
                    }
                }
                previous_bottom = bottom;
                assert!(line["shift_x"].as_f64().unwrap().abs() <= 1.2 + 0.001);
                assert!(line["shift_y"].as_f64().unwrap().abs() <= 1.4 + 0.001);
            }
        }
    }
}
