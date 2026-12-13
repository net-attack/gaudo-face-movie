//! Original image rendering in an isolated, bundled imaging worker.
use axum::{body::Bytes,extract::{DefaultBodyLimit,Path},http::HeaderMap,response::{IntoResponse,Response},routing::post,Json,Router};
use serde::Deserialize;
use serde_json::{json,Value};
use std::{collections::HashSet,io::{BufRead,BufReader,Write},path::PathBuf,process::{Child,ChildStdin,ChildStdout,Stdio},sync::{Arc,Mutex},time::{Duration,Instant}};
type Failure=(axum::http::StatusCode,String);
fn fail(message:impl ToString)->Failure{crate::fail(&message.to_string())}
#[derive(Deserialize)]
struct Tile{x:u32,y:u32,w:u32,h:u32,source:u64}
#[derive(Deserialize)]
struct Plan{width:u32,height:u32,format:String,max_bytes:u64,tiles:Vec<Tile>}
struct Job{id:String,dir:PathBuf,child:Arc<Mutex<Child>>,input:ChildStdin,output:BufReader<ChildStdout>,sources:HashSet<u64>,done:HashSet<u64>,touched:Instant}
impl Drop for Job{fn drop(&mut self){if let Ok(mut child)=self.child.lock(){let _=child.kill();let _=child.wait();}let _=std::fs::remove_dir_all(&self.dir);}}
static JOB:Mutex<Option<Job>>=Mutex::new(None);
static ACTIVE_CHILD:Mutex<Option<(String,Arc<Mutex<Child>>)>>=Mutex::new(None);
fn read(job:&mut Job)->Result<Value,Failure>{let mut line=String::new();job.output.read_line(&mut line).map_err(fail)?;let result:Value=serde_json::from_str(&line).map_err(|_|fail("The imaging worker stopped. Check the installed imaging runtime."))?;if let Some(error)=result.get("error"){return Err(fail(error.as_str().unwrap_or("Mosaic rendering failed.")));}Ok(result)}
fn worker()->std::process::Command{
 let bundled=std::env::current_exe().ok().and_then(|path|path.parent().map(|dir|dir.join("runtime/imaging").join(if cfg!(windows){"gaudo-imaging.exe"}else{"gaudo-imaging"}))).filter(|path|path.is_file()).unwrap_or_else(||crate::runtime::helper("gaudo-imaging"));
 if bundled.is_absolute(){return crate::runtime::command(bundled);}
 let local=std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../.venv-build").join(if cfg!(windows){"Scripts/python.exe"}else{"bin/python"});
 let mut command=crate::runtime::command(if local.is_file(){local.into_os_string()}else{if cfg!(windows){"python"}else{"python3"}.into()});
 command.args(["-c",include_str!("imaging.py")]);command
}
pub async fn unpack_original(body:Bytes)->Result<Bytes,Failure>{
 tokio::task::spawn_blocking(move||{
  let mut child=worker().arg("--unpack-original").stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().map_err(fail)?;
  let mut input=child.stdin.take().unwrap();let writer=std::thread::spawn(move||input.write_all(&body));
  let output=child.wait_with_output().map_err(fail)?;let _=writer.join();
  if !output.status.success(){let message=serde_json::from_slice::<Value>(&output.stdout).ok().and_then(|value|value["error"].as_str().map(str::to_owned)).unwrap_or_else(||"The Synology original ZIP archive could not be opened.".into());return Err(fail(message));}
  Ok(Bytes::from(output.stdout))
 }).await.map_err(fail)?
}
async fn start(headers:HeaderMap,Json(plan):Json<Value>)->Result<Response,Failure>{
 crate::local_request(&headers)?;
 tokio::task::spawn_blocking(move||{
  let parsed:Plan=serde_json::from_value(plan.clone()).map_err(fail)?;
  if !(64..=16000).contains(&parsed.width)||!(64..=16000).contains(&parsed.height)||u64::from(parsed.width)*u64::from(parsed.height)>80_000_000||!(1_000_000..=500_000_000).contains(&parsed.max_bytes)||!matches!(parsed.format.as_str(),"heic"|"jpeg")||parsed.tiles.is_empty()||parsed.tiles.len() as u64>(u64::from(parsed.width)*u64::from(parsed.height)/64).max(30000){return Err(fail("Invalid mosaic size, format or tile count."));}
  for tile in &parsed.tiles{if tile.source==0||tile.w==0||tile.h==0||tile.x.checked_add(tile.w).is_none_or(|x|x>parsed.width)||tile.y.checked_add(tile.h).is_none_or(|y|y>parsed.height){return Err(fail("Invalid mosaic tile."));}}
  let mut guard=JOB.lock().map_err(|_|fail("Mosaic renderer unavailable."))?;
  if guard.as_ref().is_some_and(|job|job.touched.elapsed()<Duration::from_secs(1800)){return Err(fail("A mosaic is already rendering. Cancel it first."));}
  guard.take();
  let id=crate::runtime::nonce::<16>().map_err(fail)?.iter().map(|b|format!("{b:02x}")).collect::<String>();
  let dir=std::env::temp_dir().join(format!("gaudo-mosaic-{id}"));crate::runtime::private_dir(&dir).map_err(fail)?;
  let mut child=match worker().arg(&dir).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn(){Ok(child)=>child,Err(_)=>{let _=std::fs::remove_dir_all(&dir);return Err(fail("The imaging runtime could not start."));}};
  let input=child.stdin.take().ok_or_else(||fail("Imaging input unavailable."))?;let output=BufReader::new(child.stdout.take().ok_or_else(||fail("Imaging output unavailable."))?);
  let child=Arc::new(Mutex::new(child));
  *ACTIVE_CHILD.lock().map_err(fail)?=Some((id.clone(),child.clone()));
  let mut job=Job{id:id.clone(),dir,child,input,output,sources:parsed.tiles.iter().map(|tile|tile.source).collect(),done:HashSet::new(),touched:Instant::now()};
  writeln!(job.input,"{plan}").map_err(fail)?;job.input.flush().map_err(fail)?;read(&mut job)?;*guard=Some(job);
  Ok(Json(json!({"job":id})).into_response())
 }).await.map_err(fail)?
}
async fn tile(headers:HeaderMap,Path((id,source)):Path<(String,u64)>,body:Bytes)->Result<Response,Failure>{
 crate::local_request(&headers)?;
 tokio::task::spawn_blocking(move||{
  let mut guard=JOB.lock().map_err(fail)?;let job=guard.as_mut().filter(|job|job.id==id).ok_or_else(||fail("This mosaic job has ended."))?;
  if !job.sources.contains(&source){return Err(fail("Photo is not part of this mosaic."));}
  if !job.done.contains(&source){
   writeln!(job.input,"{}",json!({"action":"tile","source":source,"length":body.len()})).map_err(fail)?;job.input.write_all(&body).map_err(fail)?;job.input.flush().map_err(fail)?;read(job)?;job.done.insert(source);
  }
  job.touched=Instant::now();Ok(Json(json!({"rendered":source})).into_response())
 }).await.map_err(fail)?
}
async fn finish(headers:HeaderMap,Path(id):Path<String>)->Result<Response,Failure>{
 crate::local_request(&headers)?;
 tokio::task::spawn_blocking(move||{
  let mut guard=JOB.lock().map_err(fail)?;let job=guard.as_mut().filter(|job|job.id==id).ok_or_else(||fail("This mosaic job has ended."))?;
  if job.done!=job.sources{return Err(fail("Render all original photos before finishing."));}
  writeln!(job.input,"{}",json!({"action":"finish"})).map_err(fail)?;job.input.flush().map_err(fail)?;
  let result=read(job)?;let data=std::fs::read(job.dir.join("mosaic.result")).map_err(fail)?;
  let mime=if result["format"]=="heic"{"image/heic"}else{"image/jpeg"};let ext=if mime=="image/heic"{"heic"}else{"jpg"};
  let response=([("content-type",mime.to_owned()),("content-disposition",format!("attachment; filename=gaudo-face-mosaic.{ext}")),("cache-control","no-store".into()),("x-gaudo-quality",result["quality"].to_string())],data).into_response();guard.take();Ok(response)
 }).await.map_err(fail)?
}
async fn cancel(headers:HeaderMap,Path(id):Path<String>)->Result<Response,Failure>{
 crate::local_request(&headers)?;
 tokio::task::spawn_blocking(move||{
  {let active=ACTIVE_CHILD.lock().map_err(fail)?;if let Some((current,child))=active.as_ref(){if current==&id{let _=child.lock().map_err(fail)?.kill();}}}
  let mut guard=JOB.lock().map_err(fail)?;if guard.as_ref().is_some_and(|job|job.id==id){guard.take();}
  Ok(Json(json!({"canceled":true})).into_response())
 }).await.map_err(fail)?
}
async fn decode(headers:HeaderMap,body:Bytes)->Result<Response,Failure>{
 crate::local_request(&headers)?;
 tokio::task::spawn_blocking(move||{
  let mut child=worker().arg("--decode").stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().map_err(fail)?;
  let mut input=child.stdin.take().ok_or_else(||fail("Imaging input unavailable."))?;
  let writer=std::thread::spawn(move||input.write_all(&body));
  let result=child.wait_with_output().map_err(fail)?;let _=writer.join();
  if !result.status.success()||!result.stdout.starts_with(b"\x89PNG"){return Err(fail("This NAS original could not be decoded. Supported originals include JPEG, PNG, TIFF, WebP and HEIC."));}
  Ok(([("content-type","image/png"),("cache-control","no-store")],result.stdout).into_response())
 }).await.map_err(fail)?
}
pub fn routes()->Router<reqwest::Client>{Router::new().route("/api/imaging/decode",post(decode)).route("/api/mosaic/start",post(start)).route("/api/mosaic/tile/{id}/{source}",post(tile)).route("/api/mosaic/finish/{id}",post(finish)).route("/api/mosaic/cancel/{id}",post(cancel)).layer(DefaultBodyLimit::max(256*1024*1024))}
