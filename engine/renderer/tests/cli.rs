use std::process::Command;
#[test]
fn health_is_machine_readable() {
    let out = Command::new(env!("CARGO_BIN_EXE_renderer"))
        .arg("--health")
        .output()
        .unwrap();
    assert!(out.status.success());
    assert_eq!(
        String::from_utf8(out.stdout).unwrap().trim(),
        r#"{"status":"ok","service":"renderer","milestone":"M0"}"#
    );
}
#[test]
fn unsupported_render_does_not_claim_success() {
    let out = Command::new(env!("CARGO_BIN_EXE_renderer"))
        .arg("render")
        .output()
        .unwrap();
    assert!(!out.status.success());
    assert!(
        String::from_utf8(out.stderr)
            .unwrap()
            .contains("Usage: renderer")
    );
}
