use std::{env, fs, path::Path};

/// Embarque l'installateur NSIS que `tauri build` vient de fabriquer.
fn main() {
    println!("cargo:rerun-if-env-changed=GWERR_PRODUCT");
    println!("cargo:rerun-if-changed=../src-tauri/tauri.conf.json");
    println!("cargo:rerun-if-changed=app.manifest");
    println!("cargo:rerun-if-changed=../dist-installer");
    let config: serde_json::Value = serde_json::from_str(&fs::read_to_string("../src-tauri/tauri.conf.json").unwrap()).unwrap();
    let version = config["version"].as_str().unwrap();
    // `GWERR_PRODUCT` sert aux essais : une installation à part, qui ne touche pas la vraie.
    let product = env::var("GWERR_PRODUCT").unwrap_or_else(|_| config["productName"].as_str().unwrap().into());

    let root = Path::new(&env::var("CARGO_MANIFEST_DIR").unwrap()).join("../target/release");
    let nsis = root.join(format!("bundle/nsis/{product}_{version}_x64-setup.exe"));
    println!("cargo:rerun-if-changed={}", nsis.display());
    let inside = Path::new(&env::var("OUT_DIR").unwrap()).join("nsis.exe");
    if nsis.exists() {
        fs::copy(&nsis, &inside).unwrap();
    } else if env::var("PROFILE").unwrap() == "release" {
        panic!("{} manque : lancer `npm run installer`.", nsis.display());
    } else {
        fs::write(&inside, []).unwrap();
    }
    let size = fs::metadata(root.join("gwerr.exe")).map_or(0, |m| m.len());
    println!("cargo:rerun-if-changed=../src-tauri/soundfonts");
    let fonts: Vec<(String, u64)> = fs::read_dir("../src-tauri/soundfonts").unwrap().flatten().filter(|f| f.path().extension().is_some_and(|e| e == "sf2")).map(|f| (format!("soundfonts/{}", f.file_name().to_string_lossy()), f.metadata().unwrap().len())).collect();
    fs::write(Path::new(&env::var("OUT_DIR").unwrap()).join("files.rs"), format!("&{:?}", [vec![("gwerr.exe".to_string(), size)], fonts].concat())).unwrap();
    println!("cargo:rustc-env=GWERR_VERSION={version}");
    println!("cargo:rustc-env=GWERR_PRODUCT={product}");

    let windows = tauri_build::WindowsAttributes::new().app_manifest(include_str!("app.manifest"));
    tauri_build::try_build(tauri_build::Attributes::new().windows_attributes(windows)).unwrap();
}
