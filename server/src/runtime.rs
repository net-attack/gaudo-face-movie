//! Locate portable helpers relative to the executable, independent of the working directory.
use std::{fs, io, path::{Path, PathBuf}, process::Command};

pub fn helper(name: &str) -> PathBuf {
    let filename = format!("{name}{}", std::env::consts::EXE_SUFFIX);
    if let Ok(exe) = std::env::current_exe() {
        let bundled = exe.parent().unwrap().join("runtime").join(&filename);
        if bundled.is_file() { return bundled; }
    }
    PathBuf::from(filename)
}

pub fn command(program: impl AsRef<std::ffi::OsStr>) -> Command {
    let command = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let mut command = command;
        command.creation_flags(0x08000000); // CREATE_NO_WINDOW for background helpers
        return command;
    }
    #[cfg(not(windows))]
    command
}

pub fn analyzer() -> Command {
    let bundled = helper("gaudo-analyzer");
    if bundled.is_absolute() { return command(bundled); }
    let local=Path::new(env!("CARGO_MANIFEST_DIR")).join("../.venv-build").join(if cfg!(windows){"Scripts/python.exe"}else{"bin/python"});
    let mut cmd=command(if local.is_file(){local.into_os_string()}else{if cfg!(windows){"python"}else{"python3"}.into()});
    cmd.args(["-c", include_str!("beats.py")]);
    cmd
}

pub fn private_dir(path: &Path) -> io::Result<()> {
    let mut builder = fs::DirBuilder::new();
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    builder.create(path)
}

pub fn nonce<const N: usize>() -> io::Result<[u8; N]> {
    let mut bytes = [0; N];
    getrandom::getrandom(&mut bytes).map_err(|e| io::Error::other(e.to_string()))?;
    Ok(bytes)
}

pub fn open_studio() {
    let url = "http://127.0.0.1:8766";
    #[cfg(windows)]
    let result = command("rundll32.exe").args(["url.dll,FileProtocolHandler", url]).spawn();
    #[cfg(target_os = "macos")]
    let result = command("open").arg(url).spawn();
    #[cfg(all(not(windows), not(target_os = "macos")))]
    let result = command("xdg-open").arg(url).spawn();
    if let Err(error) = result { eprintln!("Open {url} in your browser ({error})."); }
}
