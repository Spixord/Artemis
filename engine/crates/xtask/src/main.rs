use anyhow::{Context, Result};
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

fn main() -> Result<()> {
    let cmd = env::args().nth(1).unwrap_or_else(|| "help".into());

    match cmd.as_str() {
        "build" => build(),
        "build-wasm" => build_wasm(),
        "check" => check(),
        "dev" => dev(),
        "clean" => clean(),
        _ => help(),
    }
}

fn help() -> Result<()> {
    println!(
        r#"
        xtask commands:

        cargo run -p xtask build
        cargo run -p xtask build-wasm
        cargo run -p xtask check
        cargo run -p xtask dev
        cargo run -p xtask clean
        "#
    );

    Ok(())
}

fn build() -> Result<()> {
    build_wasm()?;
    Ok(())
}

fn check() -> Result<()> {
    run(Command::new("cargo").args(["check", "--workspace", "--exclude", "artemis-runtime"]))?;

    Ok(())
}

fn dev() -> Result<()> {
    build()
}

fn clean() -> Result<()> {
    run(Command::new("cargo").args(["clean"]))?;

    let wasm_dist = repo_root().join("dist");
    let angular_assets = angular_assets_dir();

    if wasm_dist.exists() {
        fs::remove_dir_all(&wasm_dist)?;
    }

    if angular_assets.exists() {
        fs::remove_dir_all(&angular_assets)?;
    }

    Ok(())
}

fn build_wasm() -> Result<()> {
    ensure_wasm_pack()?;

    let repo = repo_root();

    let core_manifest = repo.join("artemis-runtime");

    let pkg_dir = repo.join("dist/pkg");
    let angular_dir = angular_assets_dir();

    if pkg_dir.exists() {
        fs::remove_dir_all(&pkg_dir)?;
    }

    fs::create_dir_all(&pkg_dir)?;
    fs::create_dir_all(&angular_dir)?;

    run(Command::new("wasm-pack")
        .args([
            "build",
            core_manifest.to_str().unwrap(),
            "--target",
            "web",
            "--out-dir",
        ])
        .arg(pkg_dir.as_os_str())
        .arg("--dev")
        .env(
            "RUSTFLAGS",
            "--cfg=web_sys_unstable_apis --remap-path-prefix=/mnt/d/=D:/",
        ))?;

    copy_dir_all(&pkg_dir, &angular_dir)?;

    println!();
    println!("WASM build complete");
    println!("Copied to Angular assets:");
    println!("{}", angular_dir.display());

    Ok(())
}

fn ensure_wasm_pack() -> Result<()> {
    let status = Command::new("wasm-pack")
        .arg("--version")
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status();

    match status {
        Ok(s) if s.success() => Ok(()),
        _ => anyhow::bail!("wasm-pack not installed.\nInstall with:\ncargo install wasm-pack"),
    }
}

fn run(cmd: &mut Command) -> Result<()> {
    println!("Running: {:?}", cmd);

    let status = cmd.status().context("failed to execute command")?;

    if !status.success() {
        anyhow::bail!("command failed");
    }

    Ok(())
}

fn repo_root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .to_path_buf()
}

fn angular_assets_dir() -> PathBuf {
    repo_root().join("../../client/src/assets/wasm")
}

fn copy_dir_all(src: impl AsRef<Path>, dst: impl AsRef<Path>) -> Result<()> {
    fs::create_dir_all(&dst)?;

    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let ty = entry.file_type()?;

        let dst_path = dst.as_ref().join(entry.file_name());

        if ty.is_dir() {
            copy_dir_all(entry.path(), dst_path)?;
        } else {
            fs::copy(entry.path(), dst_path)?;
        }
    }

    Ok(())
}
