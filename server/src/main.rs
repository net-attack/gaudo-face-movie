mod semantic;
mod mosaic;
mod updates;
mod connection;
mod quickconnect;
mod debug;
mod export;
mod runtime;
use axum::{
    extract::State,
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use reqwest::Client;
use serde::Deserialize;
use serde_json::Value;
use std::io::Write;
use std::{process::Stdio, time::Duration};

#[derive(Deserialize)]
struct Request {
    #[serde(default)]
    nas: String,
    #[serde(default)]
    connection_id: String,
    #[serde(default)]
    team: bool,
    operation: Operation,
}
#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
enum Operation {
    Login {
        account: String,
        password: String,
        otp: String,
    },
    People {
        offset: u32,
    },
    Items {
        #[serde(default)]
        indexed: bool,
        expected: Option<u64>,
        from_time: Option<i64>,
        to_time: Option<i64>,
        candidate_limit: Option<u32>,
        #[serde(default)]
        filtered: bool,
        #[serde(default)]
        count_only: bool,
        person_id: u64,
        #[serde(default)]
        descending: bool,
        offset: u32,
        limit: u32,
    },
    Image {
        id: u64,
        cache_key: String,
        size: String,
    },
    Faces {
        id: u64,
    },
    Original {
        id: u64,
    },
    Logout,
}
type Failure = (StatusCode, String);
fn fail(message: &str) -> Failure {
    (StatusCode::BAD_REQUEST, message.into())
}

fn local_request(headers:&HeaderMap)->Result<(),Failure>{
    let host=headers.get("host").and_then(|v|v.to_str().ok()).unwrap_or("");
    if !matches!(host,"localhost:8766"|"127.0.0.1:8766") || headers.get("origin").and_then(|v|v.to_str().ok())!=Some(format!("http://{host}").as_str()) {
        return Err((StatusCode::FORBIDDEN,"Open the local Gaudo studio.".into()));
    }
    Ok(())
}

async fn revalidate_assets(mut response:Response)->Response {
    // Replacing a portable installation must not leave the browser running cached old code.
    response.headers_mut().entry(axum::http::header::CACHE_CONTROL)
        .or_insert(axum::http::HeaderValue::from_static("no-cache"));
    response
}

async fn api(
    State(client): State<Client>,
    headers: HeaderMap,
    Json(r): Json<Request>,
) -> Result<Response, Failure> {
    local_request(&headers)?;
    let is_login=matches!(&r.operation,Operation::Login{..});
    let is_logout=matches!(&r.operation,Operation::Logout);
    let (base,sid,team,source,account)=if is_login {
        let source=r.nas.trim().to_owned();
        let base=quickconnect::resolve(&client,&source).await.map_err(|error|fail(&error))?;
        let account=match &r.operation{Operation::Login{account,..}=>account.clone(),_=>unreachable!()};
        (base,String::new(),r.team,source,account)
    }else{
        let saved=connection::read().map_err(|_|fail("The saved connection could not be read."))?
            .ok_or((StatusCode::UNAUTHORIZED,"Connect your Synology NAS first.".into()))?;
        if !r.connection_id.is_empty() && r.connection_id!=saved.connection_id {
            return Err((StatusCode::CONFLICT,"The Synology connection changed. Select the person again.".into()));
        }
        (quickconnect::direct(&saved.nas).map_err(|error|fail(&error))?,saved.sid,saved.team,saved.source,saved.account)
    };
    // Removing a connection also works when the NAS is offline.
    if is_logout {
        connection::clear(&sid).map_err(|_|fail("The saved connection could not be removed."))?;
        tokio::spawn(async move {
            let _=client.post(base.join("/webapi/entry.cgi").unwrap()).form(&[
                ("api","SYNO.API.Auth"),("method","logout"),("version","6"),("session","Gaudo"),("_sid",&sid)
            ]).timeout(Duration::from_secs(5)).send().await;
        });
        return Ok(([("cache-control","no-store")],Json(serde_json::json!({"connected":false}))).into_response());
    }
    let prefix = if team { "SYNO.FotoTeam" } else { "SYNO.Foto" };
    let mut params = Vec::<(&str, String)>::new();
    let original=matches!(&r.operation,Operation::Original{..});
    let image = matches!(
        &r.operation,
        Operation::Image { .. } | Operation::Original { .. }
    );
    let mut catalog_lookup = None;
    let (api, method, version) = match r.operation {
        Operation::Login {
            account,
            password,
            otp,
        } => {
            params.extend([
                ("account", account),
                ("passwd", password),
                ("format", "sid".into()),
                ("session", "Gaudo".into()),
            ]);
            if !otp.is_empty() {
                params.push(("otp_code", otp));
            }
            ("SYNO.API.Auth".into(), "login", "6")
        }
        Operation::People { offset } => {
            params.extend([("offset", offset.to_string()), ("limit", "100".into())]);
            (format!("{prefix}.Browse.Person"), "list", "1")
        }
        Operation::Items {
            indexed, expected, person_id, from_time, to_time, candidate_limit, filtered, count_only,
            descending,
            offset,
            limit,
        } => {
            if indexed && offset == 0 { catalog_lookup = Some((person_id,expected,from_time,to_time,candidate_limit,descending)); }
            if !(1..=100).contains(&limit) {
                return Err(fail("Invalid page size."));
            }
            params.extend([
                ("person_id", person_id.to_string()),
                ("offset", offset.to_string()),
                ("limit", limit.to_string()),
                ("type", "photo".into()),
                ("sort_by", "takentime".into()),
                (
                    "sort_direction",
                    if descending { "desc" } else { "asc" }.into(),
                ),
                (
                    "additional",
                    r#"["thumbnail","person","resolution","orientation","description","tag","gps","address"]"#.into(),
                ),
            ]);
            if filtered {
                params.retain(|(key,_)| !matches!(*key,"person_id"|"type"));
                if count_only { params.clear(); }
                params.extend([("person",format!("[{person_id}]")),("person_policy","or".into()),("item_type","[-1]".into())]);
                let mut span=serde_json::Map::new();
                if let Some(t)=from_time { span.insert("start_time".into(),t.into()); }
                if let Some(t)=to_time { span.insert("end_time".into(),t.into()); }
                if !span.is_empty(){ params.push(("time",serde_json::json!([span]).to_string())); }
                (format!("{prefix}.Browse.Item"),if count_only {"count_with_filter"} else {"list_with_filter"},"2")
            } else {
                (format!("{prefix}.Browse.Item"), "list", "1")
            }
        }
        Operation::Faces { id } => {
            params.push(("id_item", id.to_string()));
            (format!("{prefix}.Browse.Item"), "list_face", "7")
        }
        Operation::Image {
            id,
            cache_key,
            size,
        } => {
            if !matches!(size.as_str(), "xl" | "m" | "sm") {
                return Err(fail("Invalid preview size."));
            }
            params.extend([
                ("id", id.to_string()),
                ("cache_key", cache_key),
                ("type", "unit".into()),
                ("size", size),
            ]);
            (format!("{prefix}.Thumbnail"), "get", "1")
        }
        Operation::Original { id } => {
            params.extend([
                ("item_id", format!("[{id}]")),
                ("force_download", "true".into()),
            ]);
            (format!("{prefix}.Download"), "download", "1")
        }
        Operation::Logout => {
            params.push(("session", "Gaudo".into()));
            ("SYNO.API.Auth".into(), "logout", "6")
        }
    };
    if method != "login" {
        if sid.is_empty() {
            return Err(fail("Sign in again."));
        }
        if !image {
            params.push(("_sid", sid.clone()));
        }
    }
    params.extend([
        ("api", api.clone()),
        ("method", method.into()),
        ("version", version.into()),
    ]);
    let endpoint = base.join("/webapi/entry.cgi").unwrap();
    let request = if image {
        client
            .get(endpoint)
            .header("cookie", format!("id={}", sid))
            .query(&params)
    } else {
        client.post(endpoint).form(&params)
    };
    let response = request.send().await.map_err(|_| {
        fail("DSM could not be reached. Check the address, port and HTTPS certificate.")
    })?;
    if image && response.status() == StatusCode::NOT_FOUND {
        return Err((
            StatusCode::NOT_FOUND,
            "Preview unavailable (HTTP 404).".into(),
        ));
    }
    if response.status()==StatusCode::UNAUTHORIZED {
        let _=connection::clear(&sid);
        return Err((StatusCode::UNAUTHORIZED,"Your Synology session has expired. Please sign in again.".into()));
    }
    if !response.status().is_success() {
        return Err(fail(&format!(
            "{api}.{method} returned HTTP {}.",
            response.status().as_u16()
        )));
    }
    let mime = response
        .headers()
        .get("content-type")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_owned();
    if original {
        let attachment=response.headers().get("content-disposition").and_then(|value|value.to_str().ok()).unwrap_or("").to_lowercase();
        let raw=["raw","raf","nef","nrw","cr2","cr3","crw","arw","sr2","srf","dng","rw2","rwl","orf","ori","pef","ptx","srw","x3f","3fr","fff","iiq","mos","mrw","erf","mef","kdc","dcr","k25","r3d","rwz"];
        let raw_name=raw.iter().any(|extension|attachment.split(['"',';',' ']).any(|part|part.ends_with(&format!(".{extension}"))));
        let raw_mime=raw.iter().any(|extension|mime.to_lowercase().ends_with(&format!("-{extension}")))||mime.to_lowercase().contains("/raw");
        if raw_name||raw_mime{return Err((StatusCode::UNSUPPORTED_MEDIA_TYPE,"Camera RAW originals are excluded. Choose JPEG, PNG, HEIC, TIFF or WebP photos.".into()));}
    }
    let mut bytes = response
            .bytes()
            .await
            .map_err(|_| fail("Image transfer interrupted."))?;
    if original && (bytes.starts_with(b"PK\x03\x04") || bytes.starts_with(b"PK\x05\x06")){bytes=mosaic::unpack_original(bytes).await?;}
    let image_signature = bytes.starts_with(&[0xff, 0xd8, 0xff])
        || bytes.starts_with(b"\x89PNG\r\n\x1a\n")
        || bytes.starts_with(b"GIF8")
        || (bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP"))
        || bytes.starts_with(b"II*\0") || bytes.starts_with(b"MM\0*")
        || bytes.starts_with(b"II+\0") || bytes.starts_with(b"MM\0+") || bytes.starts_with(b"BM")
        || bytes.get(4..8) == Some(b"ftyp");
    if image && (image_signature || mime.starts_with("image/")) {
        return Ok((
            [
                ("content-type", "application/octet-stream"),
                ("cache-control", "no-store"),
            ],
            bytes,
        )
            .into_response());
    }
    let result: Value = serde_json::from_slice(&bytes).map_err(|_| {
        fail(&format!("{api}.{method} returned unsupported data (type: {}, {} bytes).",
            if mime.is_empty() { "unspecified" } else { &mime }, bytes.len()))
    })?;
    if method != "login" && result["success"] == false
        && matches!(result["error"]["code"].as_u64(), Some(106 | 107 | 119))
    {
        let _=connection::clear(&sid);
        return Err((StatusCode::UNAUTHORIZED, "Your Synology session has expired. Please sign in again.".into()));
    }
    if result["success"] != true || image {
        return Err(fail(&format!(
            "Synology returned error {}. Check your login, one-time code and Photos permissions.",
            result["error"]["code"]
        )));
    }
    if is_login {
        let token=result["data"]["sid"].as_str().filter(|sid|!sid.is_empty()).ok_or_else(||fail("Synology did not return a session."))?;
        let connection_id=runtime::nonce::<16>().map_err(|_|fail("Could not create a connection identifier."))?
            .iter().map(|b|format!("{b:02x}")).collect::<String>();
        let saved=connection::SavedConnection{source,nas:base.to_string(),account,team,sid:token.to_owned(),connection_id};
        connection::save(&saved).map_err(|_|fail("The connection could not be saved on this device."))?;
        return Ok(([("cache-control","no-store")],Json(saved.public())).into_response());
    }
    if let Some((person, expected, from_time, to_time, candidate_limit, descending)) = catalog_lookup {
        let input = serde_json::json!({"person":person, "expected":expected, "from":from_time, "to":to_time, "limit":candidate_limit,"recent":descending,
            "space":if team {"shared"}else{"personal"}, "nas_host":base.host_str(),
            "live":result["data"]["list"]});
        let catalog = tokio::task::spawn_blocking(move || -> Option<Value> {
            let mut child = std::process::Command::new("/home/don/repos/synopticon/.venv/bin/python")
                .args(["-B","-c",include_str!("capture_dates.py")])
                .stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().ok()?;
            child.stdin.take()?.write_all(input.to_string().as_bytes()).ok()?;
            let output=child.wait_with_output().ok()?;
            serde_json::from_slice(&output.stdout).ok()
        }).await.ok().flatten();
        if let Some(data)=catalog.filter(|v| v["indexed"].as_bool()==Some(true)) {
            return Ok(([("cache-control","no-store")],Json(data)).into_response());
        }
    }
    Ok((
        [("cache-control", "no-store")],
        Json(result["data"].clone()),
    )
        .into_response())
}

#[derive(Deserialize)]
struct SynopticonLookup {
    space: String,
    person_id: u64,
    photo_ids: Vec<u64>,
}

async fn synopticon_faces(
    headers: HeaderMap,
    Json(input): Json<SynopticonLookup>,
) -> Result<Json<Value>, Failure> {
    let host = headers
        .get("host")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let origin = headers
        .get("origin")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    if !matches!(host, "localhost:8766" | "127.0.0.1:8766") || origin != format!("http://{host}") {
        return Err(fail("Open the local studio on port 8766."));
    }
    if !matches!(input.space.as_str(), "personal" | "shared") || input.photo_ids.len() > 500 {
        return Err(fail("Invalid Synopticon selection."));
    }
    let venv = std::path::Path::new("/home/don/repos/synopticon/.venv/bin/python");
    let python = if venv.is_file() { venv.as_os_str() } else { std::ffi::OsStr::new("python3") };
    let mut child = std::process::Command::new(python)
        .arg("-c")
        .arg(include_str!("synopticon_faces.py"))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| fail("Could not open the Synopticon database."))?;
    let body=serde_json::to_vec(&serde_json::json!({"space":input.space,"person_id":input.person_id,"photo_ids":input.photo_ids})).map_err(|_|fail("Invalid Synopticon request."))?;
    if let Some(mut stdin) = child.stdin.take() {
        stdin
            .write_all(&body)
            .map_err(|_| fail("Synopticon request failed."))?;
    }
    let output = child
        .wait_with_output()
        .map_err(|_| fail("Synopticon lookup failed."))?;
    if !output.status.success() {
        return Err(fail("Synopticon database lookup failed."));
    }
    let result: Value = serde_json::from_slice(&output.stdout)
        .map_err(|_| fail("Synopticon returned invalid face data."))?;
    Ok(Json(result))
}

#[tokio::main]
async fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args.iter().any(|arg| arg == "--help" || arg == "-h") {
        println!("Gaudo {}\nUsage: gaudo [--no-browser]\nKeep this window open while using Gaudo. Press Ctrl+C to stop.", env!("CARGO_PKG_VERSION"));
        return;
    }
    if args.iter().any(|arg| arg == "--version") {
        println!("Gaudo {}", env!("CARGO_PKG_VERSION"));
        return;
    }
    let client = Client::builder()
        .timeout(Duration::from_secs(45))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .unwrap();
    let app = Router::new()
        .route("/title-card.mjs",get(||async{([("content-type","text/javascript")],include_str!("../../title-card.mjs"))}))
        .route("/mosaic-targets.mjs",get(||async{([("content-type","text/javascript")],include_str!("../../mosaic-targets.mjs"))}))
        .route("/mosaic-viewer.js",get(||async{([("content-type","text/javascript")],include_str!("../../mosaic-viewer.js"))}))
        .route("/mosaic-viewport.mjs",get(||async{([("content-type","text/javascript")],include_str!("../../mosaic-viewport.mjs"))}))
        .route("/mosaic.js",get(||async{([("content-type","text/javascript")],include_str!("../../mosaic.js") )}))
        .route("/mosaic-worker.js",get(||async{([("content-type","text/javascript")],include_str!("../../mosaic-worker.js") )}))
        .route("/mosaic-plan.mjs",get(||async{([("content-type","text/javascript")],include_str!("../../mosaic-plan.mjs") )}))
        .route("/photo-formats.mjs",get(||async{([("content-type","text/javascript")],include_str!("../../photo-formats.mjs"))}))
        .route("/original-photo.js",get(||async{([("content-type","text/javascript")],include_str!("../../original-photo.js"))}))
        .route("/preview.js",get(||async{([("content-type","text/javascript")],include_str!("../../preview.js"))}))
        .route("/face-review.js",get(||async{([("content-type","text/javascript")],include_str!("../../face-review.js"))}))
        .route("/photo-quality.mjs",get(||async{([("content-type","text/javascript")],include_str!("../../photo-quality.mjs"))}))
        .route("/face-identity.mjs",get(||async{([("content-type","text/javascript")],include_str!("../../face-identity.mjs"))}))
        .route("/nas-links.mjs",get(||async{([("content-type","text/javascript")],include_str!("../../nas-links.mjs"))}))
        .route("/updates.js",get(||async{([("content-type","text/javascript")],include_str!("../../updates.js"))}))
        .route("/theme.js",get(||async{([("content-type","text/javascript")],include_str!("../../theme.js"))}))
        .route("/notifications.js",get(||async{([("content-type","text/javascript")],include_str!("../../notifications.js"))}))
        .route("/activity.js",get(||async{([("content-type","text/javascript")],include_str!("../../activity.js"))}))
        .route("/activity-state.mjs",get(||async{([("content-type","text/javascript")],include_str!("../../activity-state.mjs"))}))
        .route("/library-cache.mjs",get(||async{([("content-type","text/javascript")],include_str!("../../library-cache.mjs"))}))
        .route("/library-session.mjs",get(||async{([("content-type","text/javascript")],include_str!("../../library-session.mjs"))}))
        .route("/person-picker.js",get(||async{([("content-type","text/javascript")],include_str!("../../person-picker.js"))}))
        .route("/cache-settings.js",get(||async{([("content-type","text/javascript")],include_str!("../../cache-settings.js"))}))
        .route("/models/ssd_mobilenetv1_model-shard1",get(||async{([("content-type","application/octet-stream")],include_bytes!("../../models/ssd_mobilenetv1_model-shard1").as_slice())}))
        .route("/models/ssd_mobilenetv1_model-shard2",get(||async{([("content-type","application/octet-stream")],include_bytes!("../../models/ssd_mobilenetv1_model-shard2").as_slice())}))
        .route("/models/ssd_mobilenetv1_model-weights_manifest.json",get(||async{([("content-type","application/json")],include_bytes!("../../models/ssd_mobilenetv1_model-weights_manifest.json").as_slice())}))
        .route("/brand/ui-icons.webp",get(||async{([("content-type","image/webp")],include_bytes!("../../brand/ui-icons.webp").as_slice())}))
        .route("/brand/run-sprite.webp",get(||async{([("content-type","image/webp")],include_bytes!("../../brand/run-sprite.webp").as_slice())}))
        .route("/brand/welcome.webp",get(||async{([("content-type","image/webp")],include_bytes!("../../brand/welcome.webp").as_slice())}))
        .route("/brand/photos.webp",get(||async{([("content-type","image/webp")],include_bytes!("../../brand/photos.webp").as_slice())}))
        .route("/brand/loading.webp",get(||async{([("content-type","image/webp")],include_bytes!("../../brand/loading.webp").as_slice())}))
        .route("/brand/ready.webp",get(||async{([("content-type","image/webp")],include_bytes!("../../brand/ready.webp").as_slice())}))
        .route("/brand/film.webp",get(||async{([("content-type","image/webp")],include_bytes!("../../brand/film.webp").as_slice())}))
        .route("/brand/play.webp",get(||async{([("content-type","image/webp")],include_bytes!("../../brand/play.webp").as_slice())}))
        .route("/brand/mascot.jpg",get(||async{([("content-type","image/jpeg")],include_bytes!("../../brand/mascot.jpg").as_slice())}))
        .route("/studio.css",get(||async{([("content-type","text/css")],include_str!("../../studio.css"))}))
        .route("/workflow.js",get(||async{([("content-type","text/javascript")],include_str!("../../workflow.js"))}))
        .route("/film-timeline.js",get(||async{([("content-type","text/javascript")],include_str!("../../film-timeline.js"))}))
        .route("/face-geometry.mjs", get(|| async { ([("content-type","text/javascript")],include_str!("../../face-geometry.mjs")) }))
        .merge(export::routes()).merge(debug::routes()).merge(mosaic::routes()).merge(semantic::routes())
        .route("/photo-cache.mjs", get(|| async { ([("content-type","text/javascript")],include_str!("../../photo-cache.mjs")) }))
        .route("/story-plan.mjs", get(|| async { ([("content-type","text/javascript")],include_str!("../../story-plan.mjs")) }))
        .route("/highlights.mjs", get(|| async { ([("content-type","text/javascript")],include_str!("../../highlights.mjs")) }))
        .route("/semantic-story.mjs",get(||async{([("content-type","text/javascript")],include_str!("../../semantic-story.mjs"))}))
        .route("/semantic-story.js",get(||async{([("content-type","text/javascript")],include_str!("../../semantic-story.js"))}))
        .route("/music-story.mjs",get(||async{([("content-type","text/javascript")],include_str!("../../music-story.mjs"))}))
        .route("/music-engine.mjs", get(|| async { ([("content-type","text/javascript")],include_str!("../../music-engine.mjs")) }))
        .route(
            "/brand/banner.webp",
            get(|| async {
                (
                    [("content-type", "image/webp")],
                    include_bytes!("../../brand/banner.webp").as_slice(),
                )
            }),
        )
        .route(
            "/brand/icon.png",
            get(|| async {
                (
                    [("content-type", "image/png")],
                    include_bytes!("../../brand/icon.png").as_slice(),
                )
            }),
        )
        .route(
            "/models/exifr.js",
            get(|| async {
                (
                    [("content-type", "text/javascript")],
                    include_str!("../../models/exifr.js"),
                )
            }),
        )
        .route(
            "/studio.js",
            get(|| async {
                (
                    [("content-type", "text/javascript")],
                    include_str!("../../studio.js"),
                )
            }),
        )
        .route(
            "/",
            get(|| async { axum::response::Html(include_str!("../../index.html")) }),
        )
        .route(
            "/movie.js",
            get(|| async {
                (
                    [("content-type", "text/javascript")],
                    include_str!("../../movie.js"),
                )
            }),
        )
        .route(
            "/synology.js",
            get(|| async {
                (
                    [("content-type", "text/javascript")],
                    include_str!("../../synology.js"),
                )
            }),
        )
        .route(
            "/target/wasm32-unknown-unknown/release/gaudo_face_movie.wasm",
            get(|| async {
                (
                    [("content-type", "application/wasm")],
                    include_bytes!(
                        "../../target/wasm32-unknown-unknown/release/gaudo_face_movie.wasm"
                    )
                    .as_slice(),
                )
            }),
        )
        .route(
            "/recognition.js",
            get(|| async {
                (
                    [("content-type", "text/javascript")],
                    include_bytes!("../../recognition.js").as_slice(),
                )
            }),
        )
        .route(
            "/models/face-api.min.js",
            get(|| async {
                (
                    [("content-type", "text/javascript")],
                    include_bytes!("../../models/face-api.min.js").as_slice(),
                )
            }),
        )
        .route(
            "/models/face_landmark_68_model-shard1",
            get(|| async {
                (
                    [("content-type", "application/octet-stream")],
                    include_bytes!("../../models/face_landmark_68_model-shard1").as_slice(),
                )
            }),
        )
        .route(
            "/models/face_landmark_68_model-weights_manifest.json",
            get(|| async {
                (
                    [("content-type", "application/json")],
                    include_bytes!("../../models/face_landmark_68_model-weights_manifest.json")
                        .as_slice(),
                )
            }),
        )
        .route(
            "/models/face_recognition_model-shard1",
            get(|| async {
                (
                    [("content-type", "application/octet-stream")],
                    include_bytes!("../../models/face_recognition_model-shard1").as_slice(),
                )
            }),
        )
        .route(
            "/models/face_recognition_model-shard2",
            get(|| async {
                (
                    [("content-type", "application/octet-stream")],
                    include_bytes!("../../models/face_recognition_model-shard2").as_slice(),
                )
            }),
        )
        .route(
            "/models/face_recognition_model-weights_manifest.json",
            get(|| async {
                (
                    [("content-type", "application/json")],
                    include_bytes!("../../models/face_recognition_model-weights_manifest.json")
                        .as_slice(),
                )
            }),
        )
        .route(
            "/models/tiny_face_detector_model-shard1",
            get(|| async {
                (
                    [("content-type", "application/octet-stream")],
                    include_bytes!("../../models/tiny_face_detector_model-shard1").as_slice(),
                )
            }),
        )
        .route(
            "/models/tiny_face_detector_model-weights_manifest.json",
            get(|| async {
                (
                    [("content-type", "application/json")],
                    include_bytes!("../../models/tiny_face_detector_model-weights_manifest.json")
                        .as_slice(),
                )
            }),
        )
        .route("/api/updates",post(updates::check))
        .route("/api/connection", post(connection::status))
        .route("/api/connection/refresh", post(connection::refresh))
        .route("/api/synology", post(api))
        .route("/api/synopticon/faces", post(synopticon_faces))
        .with_state(client)
        .layer(axum::middleware::map_response(revalidate_assets));
    let listener = match tokio::net::TcpListener::bind("127.0.0.1:8766").await {
        Ok(listener) => listener,
        Err(error) => {
            eprintln!("Gaudo could not start: {error}. Close any existing Gaudo window and try again.");
            std::process::exit(1);
        }
    };
    println!("Gaudo: http://127.0.0.1:8766\nKeep this window open. Press Ctrl+C to stop.");
    if !args.iter().any(|arg| arg == "--no-browser") { runtime::open_studio(); }
    axum::serve(listener, app).await.unwrap();
}
