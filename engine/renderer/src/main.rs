fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args == ["--health"] {
        println!(r#"{{"status":"ok","service":"renderer","milestone":"M0"}}"#);
    } else {
        eprintln!("Usage: renderer --health. PDF rendering is planned for M1.");
        std::process::exit(2);
    }
}
