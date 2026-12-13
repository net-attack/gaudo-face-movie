//! The NAS session belongs to the local program, never to browser storage.
use axum::{http::HeaderMap, Json};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{fs, io::{self, Write}, path::PathBuf, sync::Mutex};
use crate::Failure;
static LOCK: Mutex<()> = Mutex::new(());

#[derive(Clone, Deserialize, Serialize)]
pub struct SavedConnection {
    pub source: String,
    pub nas: String,
    pub account: String,
    pub team: bool,
    pub sid: String,
    #[serde(default)]
    pub connection_id: String,
}
impl SavedConnection {
    pub fn public(&self) -> Value {
        json!({"connected":true,"source":self.source,"nas":self.nas,"account":self.account,"team":self.team,"connection_id":self.connection_id})
    }
}
fn directory() -> io::Result<PathBuf> {
    if let Some(path)=std::env::var_os("GAUDO_CONFIG_DIR") { return Ok(PathBuf::from(path)); }
    #[cfg(windows)]
    if let Some(path)=std::env::var_os("APPDATA") { return Ok(PathBuf::from(path).join("Gaudo")); }
    if let Some(path)=std::env::var_os("XDG_CONFIG_HOME") { return Ok(PathBuf::from(path).join("gaudo")); }
    std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })
        .map(|home|PathBuf::from(home).join(".config").join("gaudo"))
        .ok_or_else(||io::Error::other("The user profile directory is not available."))
}
fn load() -> io::Result<Option<SavedConnection>> {
    match fs::read(directory()?.join("connection.json")) {
        Ok(data)=>serde_json::from_slice(&data).map(Some).map_err(io::Error::other),
        Err(error) if error.kind()==io::ErrorKind::NotFound=>Ok(None),
        Err(error)=>Err(error),
    }
}
pub fn read() -> io::Result<Option<SavedConnection>> {
    let _guard=LOCK.lock().map_err(|_|io::Error::other("Connection storage is not available."))?;
    load()
}
fn write(connection:&SavedConnection) -> io::Result<()> {
    let dir=directory()?;
    fs::create_dir_all(&dir)?;
    #[cfg(unix)] {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&dir,fs::Permissions::from_mode(0o700))?;
    }
    let nonce=crate::runtime::nonce::<8>()?.iter().map(|b|format!("{b:02x}")).collect::<String>();
    let temporary=dir.join(format!("connection-{nonce}.tmp"));
    let mut options=fs::OpenOptions::new();options.write(true).create_new(true);
    #[cfg(unix)] {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let result=(|| {
        let mut file=options.open(&temporary)?;
        file.write_all(&serde_json::to_vec(connection)?)?;file.sync_all()?;drop(file);
        fs::rename(&temporary,dir.join("connection.json"))
    })();
    if result.is_err(){let _=fs::remove_file(temporary);}
    result
}
pub fn save(connection:&SavedConnection)->io::Result<()> {
    let _guard=LOCK.lock().map_err(|_|io::Error::other("Connection storage is not available."))?;
    write(connection)
}
pub fn replace_if_current(connection:&SavedConnection)->io::Result<bool>{
    let _guard=LOCK.lock().map_err(|_|io::Error::other("Connection storage is not available."))?;
    if !load()?.is_some_and(|old|old.sid==connection.sid){return Ok(false);}
    write(connection)?;Ok(true)
}
pub fn clear(sid:&str) -> io::Result<()> {
    let _guard=LOCK.lock().map_err(|_|io::Error::other("Connection storage is not available."))?;
    if load()?.is_some_and(|connection|connection.sid==sid) { fs::remove_file(directory()?.join("connection.json"))?; }
    Ok(())
}
pub async fn status(headers:HeaderMap) -> Result<Json<Value>,Failure> {
    crate::local_request(&headers)?;
    let saved=read().map_err(|_|crate::fail("The saved connection could not be read."))?;
    Ok(Json(saved.map_or_else(||json!({"connected":false}),|saved|saved.public())))
}

pub async fn refresh(axum::extract::State(client):axum::extract::State<reqwest::Client>,headers:HeaderMap)->Result<Json<Value>,Failure>{
    crate::local_request(&headers)?;
    let mut saved=read().map_err(|_|crate::fail("The saved connection could not be read."))?
        .ok_or_else(||crate::fail("Connect your Synology NAS first."))?;
    saved.nas=crate::quickconnect::resolve(&client,&saved.source).await.map_err(|error|crate::fail(&error))?.to_string();
    if !replace_if_current(&saved).map_err(|_|crate::fail("The updated connection could not be saved."))? {
        return Err((axum::http::StatusCode::CONFLICT,"The connection changed while it was being checked.".into()));
    }
    Ok(Json(saved.public()))
}
