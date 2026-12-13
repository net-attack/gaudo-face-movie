//! Opt-in local speech and image matching in an isolated, cancellable worker.
use axum::{body::Bytes,extract::{DefaultBodyLimit,Path,Query},http::HeaderMap,response::{IntoResponse,Response},routing::post,Json,Router};
use serde::Deserialize;
use serde_json::{json,Value};
use std::{collections::HashMap,io::{BufRead,BufReader,Write},path::PathBuf,process::{Child,ChildStdin,Stdio},sync::{Arc,Mutex},time::{Duration,Instant}};
type Failure=(axum::http::StatusCode,String);
fn fail(message:impl ToString)->Failure{crate::fail(&message.to_string())}
struct Progress{info:Value,images:HashMap<u64,Value>}
struct Job{id:String,folder:PathBuf,child:Arc<Mutex<Child>>,input:Arc<Mutex<ChildStdin>>,state:Arc<Mutex<Progress>>,touched:Instant}
impl Drop for Job{fn drop(&mut self){if let Ok(mut child)=self.child.lock(){let _=child.kill();let _=child.wait();}let _=std::fs::remove_dir_all(&self.folder);}}
static JOB:Mutex<Option<Job>>=Mutex::new(None);
fn worker()->std::process::Command{
 let bundled=std::env::current_exe().ok().and_then(|path|path.parent().map(|dir|dir.join("runtime/semantic").join(if cfg!(windows){"gaudo-semantic.exe"}else{"gaudo-semantic"}))).filter(|path|path.is_file());
 if let Some(path)=bundled{return crate::runtime::command(path);}
 let local=std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../.venv-build").join(if cfg!(windows){"Scripts/python.exe"}else{"bin/python"});
 let mut command=crate::runtime::command(if local.is_file(){local.into_os_string()}else{if cfg!(windows){"python"}else{"python3"}.into()});
 command.args(["-c",include_str!("semantic.py")]);command
}
#[derive(Deserialize)]struct Settings{group:String,context:Option<String>,online:Option<bool>,fingerprint:Option<bool>}
async fn start(headers:HeaderMap,Query(settings):Query<Settings>,body:Bytes)->Result<Response,Failure>{
 crate::local_request(&headers)?;
 if settings.group.is_empty()||settings.group.len()>4096||settings.context.as_ref().is_some_and(|text|text.len()>4000)||body.is_empty(){return Err(fail("Choose a person and a song before analyzing locally."));}
 let mut slot=JOB.lock().map_err(fail)?;if slot.as_ref().is_some_and(|job|job.touched.elapsed()>Duration::from_secs(600)){slot.take();}
 if slot.is_some(){return Err(fail("A local song-story analysis is already running."));}
 let id=crate::runtime::nonce::<16>().map_err(fail)?.iter().map(|byte|format!("{byte:02x}")).collect::<String>();
 let folder=std::env::temp_dir().join(format!("gaudo-semantic-{id}"));crate::runtime::private_dir(&folder).map_err(fail)?;
 let audio=folder.join("soundtrack.audio");std::fs::write(&audio,body).map_err(fail)?;
 let mut child=match worker().stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn(){Ok(child)=>child,Err(error)=>{let _=std::fs::remove_dir_all(&folder);return Err(fail(format!("The local AI runtime could not start: {error}")));}};
 let mut input=child.stdin.take().unwrap();let output=child.stdout.take().unwrap();
 writeln!(input,"{}",json!({"audio":audio,"group":settings.group,"context":settings.context.unwrap_or_default(),"online":settings.online.unwrap_or(false),"fingerprint":settings.fingerprint.unwrap_or(true)})).map_err(fail)?;
 let state=Arc::new(Mutex::new(Progress{info:json!({"ready":false,"phase":"Preparing local AI models","done":0,"total":null,"processed":0,"cached":0}),images:HashMap::new()}));
 let reader_state=state.clone();
 std::thread::spawn(move||{
  for line in BufReader::new(output).lines(){let Ok(line)=line else{break};let Ok(message)=serde_json::from_str::<Value>(&line)else{continue};let Ok(mut state)=reader_state.lock()else{break};
   if let Some(error)=message.get("error"){state.info["error"]=error.clone();}
   if let Some(ready)=message.get("ready"){state.info["ready"]=json!(true);state.info["speech"]=ready.clone();state.info["phase"]=json!("Matching the person's photos locally");}
   if let Some(image)=message.get("image"){if let Some(index)=image["id"].as_u64(){state.images.insert(index,image.clone());state.info["processed"]=json!(state.info["processed"].as_u64().unwrap_or(0)+1);if image["cached"]==true{state.info["cached"]=json!(state.info["cached"].as_u64().unwrap_or(0)+1);}}}
   for key in ["phase","done","total"]{if let Some(value)=message.get(key){state.info[key]=value.clone();}}
  }
  if let Ok(mut state)=reader_state.lock(){if state.info.get("error").is_none(){state.info["error"]=json!("The local AI worker stopped. Retry the analysis; normal photo selection is still available.");}}
 });
 *slot=Some(Job{id:id.clone(),folder,child:Arc::new(Mutex::new(child)),input:Arc::new(Mutex::new(input)),state,touched:Instant::now()});
 Ok(Json(json!({"job":id})).into_response())
}
async fn status(headers:HeaderMap,Path(id):Path<String>)->Result<Response,Failure>{
 crate::local_request(&headers)?;let mut slot=JOB.lock().map_err(fail)?;let job=slot.as_mut().filter(|job|job.id==id).ok_or_else(||fail("This local analysis is no longer active."))?;job.touched=Instant::now();let value=job.state.lock().map_err(fail)?.info.clone();Ok(Json(value).into_response())
}
async fn image(headers:HeaderMap,Path((id,index)):Path<(String,u64)>,body:Bytes)->Result<Response,Failure>{
 crate::local_request(&headers)?;if index>100000||body.len()>32*1024*1024{return Err(fail("Invalid photo for local analysis."));}
 let metadata=headers.get("x-photo-metadata").and_then(|value|value.to_str().ok()).unwrap_or("");
 if metadata.len()>16384{return Err(fail("Photo metadata exceeds the supported size."));}
 let metadata=reqwest::Url::parse(&format!("http://localhost/?data={metadata}")).ok().and_then(|url|url.query_pairs().find(|(key,_)|key=="data").map(|(_,value)|value.into_owned())).unwrap_or_default();
 let (state,input,path)={let mut slot=JOB.lock().map_err(fail)?;let job=slot.as_mut().filter(|job|job.id==id).ok_or_else(||fail("This local analysis is no longer active."))?;job.touched=Instant::now();(job.state.clone(),job.input.clone(),job.folder.join(format!("photo-{index}.image")))};
 if state.lock().map_err(fail)?.info["ready"]!=true{return Err(fail("Wait for local speech analysis to finish."));}
 std::fs::write(&path,body).map_err(fail)?;writeln!(input.lock().map_err(fail)?,"{}",json!({"image":{"id":index,"path":path,"metadata":metadata}})).map_err(fail)?;
 let started=Instant::now();loop{
  {let mut progress=state.lock().map_err(fail)?;if let Some(result)=progress.images.remove(&index){return Ok(Json(result).into_response());}if let Some(error)=progress.info["error"].as_str(){return Err(fail(error));}}
  if started.elapsed()>Duration::from_secs(300){return Err(fail("Local image matching timed out. Cancel and retry."));}
  tokio::time::sleep(Duration::from_millis(25)).await;
 }
}
async fn cancel(headers:HeaderMap,Path(id):Path<String>)->Result<Response,Failure>{crate::local_request(&headers)?;let mut slot=JOB.lock().map_err(fail)?;if slot.as_ref().is_some_and(|job|job.id==id){slot.take();}Ok(Json(json!({"canceled":true})).into_response())}
async fn cache(headers:HeaderMap,Json(options):Json<Value>)->Result<Response,Failure>{
 crate::local_request(&headers)?;tokio::task::spawn_blocking(move||{let clear=options["clear"]==true;let mut task=worker().arg(if clear{"--clear"}else{"--status"}).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().map_err(fail)?;let mut input=task.stdin.take().unwrap();write!(input,"{options}").map_err(fail)?;drop(input);let output=task.wait_with_output().map_err(fail)?;if !output.status.success(){return Err(fail("The local AI cache could not be opened."));}let value:Value=serde_json::from_slice(&output.stdout).map_err(fail)?;Ok(Json(value).into_response())}).await.map_err(fail)?
}
pub fn routes()->Router<reqwest::Client>{
 tokio::spawn(async{loop{tokio::time::sleep(Duration::from_secs(60)).await;if let Ok(mut slot)=JOB.lock(){if slot.as_ref().is_some_and(|job|job.touched.elapsed()>Duration::from_secs(600)){slot.take();}}}});
 Router::new().route("/api/semantic/start",post(start)).route("/api/semantic/status/{id}",post(status)).route("/api/semantic/image/{id}/{index}",post(image)).route("/api/semantic/cancel/{id}",post(cancel)).route("/api/semantic/cache",post(cache)).layer(DefaultBodyLimit::max(256*1024*1024))
}
