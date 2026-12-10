use axum::{extract::DefaultBodyLimit,http::{HeaderMap,StatusCode},routing::post,Json,Router};
use serde::Deserialize;
use serde_json::{json,Value};
use std::{fs,io::Read,os::unix::fs::DirBuilderExt};

#[derive(Deserialize)]
struct Photo { details:Value, bytes:Vec<u8> }
#[derive(Deserialize)]
struct Package { #[serde(default)] token:Option<String>, seed:u32, settings:Value, photos:Vec<Photo> }

async fn save(headers:HeaderMap,Json(package):Json<Package>)->Result<Json<Value>,(StatusCode,String)>{
    let host=headers.get("host").and_then(|v|v.to_str().ok()).unwrap_or("");
    if !matches!(host,"localhost:8766"|"127.0.0.1:8766") ||
        headers.get("origin").and_then(|v|v.to_str().ok())!=Some(format!("http://{host}").as_str()){
        return Err((StatusCode::FORBIDDEN,"Open the local studio.".into()));
    }
    tokio::task::spawn_blocking(move||{
        if package.photos.is_empty() || package.photos.len()>10{return Err("Send 1–10 photos per batch.".to_owned());}
        let mut nonce=[0u8;12];
        fs::File::open("/dev/urandom").and_then(|mut f|f.read_exact(&mut nonce)).map_err(|e|e.to_string())?;
        let id=package.token.clone().unwrap_or_else(||nonce.iter().map(|b|format!("{b:02x}")).collect::<String>());
        if id.len()!=24 || !id.bytes().all(|b|b.is_ascii_hexdigit()){return Err("Invalid package token.".into());}
        let directory=std::env::temp_dir().join(format!("gaudo-test-{id}"));
        static LOCK:std::sync::Mutex<()>=std::sync::Mutex::new(());
        let _guard=LOCK.lock().map_err(|e|e.to_string())?;
        if package.token.is_none(){fs::DirBuilder::new().mode(0o700).create(&directory).map_err(|e|e.to_string())?;}
        let result=(||{
            let mut rows=if package.token.is_some(){
                let old:Value=serde_json::from_slice(&fs::read(directory.join("manifest.json")).map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;
                old["photos"].as_array().cloned().ok_or("Invalid manifest")?
            }else{Vec::new()};
            let offset=rows.len();
            if offset+package.photos.len()>250{return Err("Maximum 250 photos.".into());}
            for (i,photo) in package.photos.into_iter().enumerate(){
                if !photo.bytes.starts_with(b"\x89PNG\r\n\x1a\n"){return Err("Expected PNG preview.".to_owned());}
                let name=format!("{:03}.png",offset+i+1);
                fs::write(directory.join(&name),photo.bytes).map_err(|e|e.to_string())?;
                rows.push(json!({"image":name,"details":photo.details}));
            }
            let manifest=json!({"version":1,"seed":package.seed,"settings":package.settings,"photos":rows});
            fs::write(directory.join("manifest.next.json"),serde_json::to_vec_pretty(&manifest).unwrap()).map_err(|e|e.to_string())?;
            fs::rename(directory.join("manifest.next.json"),directory.join("manifest.json")).map_err(|e|e.to_string())?;
            Ok(Json(json!({"path":directory,"token":id,"count":rows.len()})))
        })();
        if result.is_err() && package.token.is_none(){let _=fs::remove_dir_all(&directory);}
        result
    }).await.map_err(|e|(StatusCode::INTERNAL_SERVER_ERROR,e.to_string()))?
      .map_err(|e|(StatusCode::BAD_REQUEST,e))
}
pub fn routes()->Router<reqwest::Client>{
    Router::new().route("/api/debug/package",post(save)).layer(DefaultBodyLimit::max(80*1024*1024))
}
