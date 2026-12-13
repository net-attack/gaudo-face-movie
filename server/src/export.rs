use axum::{
    body::Bytes,
    extract::{DefaultBodyLimit, Path, Query},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    routing::post,
    Router,
};
use serde::Deserialize;
use std::{
    fs,
    io::Write,
    path::PathBuf,
    process::{Child, Stdio},
    sync::Mutex,
    time::{Duration, Instant},
};

type Error = (StatusCode, String);
fn error(s: impl ToString) -> Error {
    (StatusCode::BAD_REQUEST, s.to_string())
}
struct Job {
    id: String,
    dir: PathBuf,
    child: Child,
    touched: Instant,
    frame_bytes: usize,
}
impl Drop for Job {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
        let _ = fs::remove_dir_all(&self.dir);
    }
}
static JOB: Mutex<Option<Job>> = Mutex::new(None);
#[derive(Deserialize, Default)]
struct Options {
    start: Option<f64>,
    scale: Option<u32>,
    repeat: Option<u32>,
    duration: Option<f64>,
    audio_length: Option<f64>,
    audio_delay: Option<f64>,
}

fn audio_filter(length: Option<f64>, delay: Option<f64>) -> String {
    let mut filter=length.filter(|s|s.is_finite()&&*s>0.).map_or_else(||"apad".to_string(),|s|{
        let fade=s.min(1.0);format!("atrim=duration={s},afade=t=out:st={}:d={fade},apad",s-fade)
    });
    if let Some(seconds)=delay.filter(|s|s.is_finite()&&*s>0.&&*s<=30.) {
        filter.push_str(&format!(",adelay={}:all=1",(seconds*1000.).round() as u32));
    }
    filter
}

#[cfg(test)]
mod title_tests {
    #[test]
    fn title_delay_preserves_song_excerpt_and_fade() {
        assert_eq!(super::audio_filter(Some(12.),Some(3.)),"atrim=duration=12,afade=t=out:st=11:d=1,apad,adelay=3000:all=1");
        assert_eq!(super::audio_filter(Some(0.5),None),"atrim=duration=0.5,afade=t=out:st=0:d=0.5,apad");
    }
    #[test]
    fn invalid_title_delays_are_ignored() {
        for delay in [f64::NAN,f64::INFINITY,-1.,31.] {
            assert_eq!(super::audio_filter(None,Some(delay)),"apad");
        }
    }
}

fn handle(action: String, h: HeaderMap, q: Options, data: Bytes) -> Result<Response, Error> {
    let host = h.get("host").and_then(|x| x.to_str().ok()).unwrap_or("");
    if !matches!(host, "localhost:8766" | "127.0.0.1:8766")
        || h.get("origin").and_then(|x| x.to_str().ok()) != Some(format!("http://{host}").as_str())
    {
        return Err(error("Open the local studio to export."));
    }
    if action == "beats" {
        let analyze=|cpu:bool| -> std::io::Result<std::process::Output> {
            let mut command=crate::runtime::analyzer();
            if cpu{command.env("GAUDO_FORCE_CPU","1").env("CUDA_VISIBLE_DEVICES","");}
            let mut task=command.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn()?;
            let mut input=task.stdin.take().unwrap();
            let write=input.write_all(&data);drop(input);
            let result=task.wait_with_output()?;write?;Ok(result)
        };
        let first=analyze(false);
        let result=match first {
            Ok(result) if result.status.success() && serde_json::from_slice::<serde_json::Value>(&result.stdout).is_ok()=>result,
            _=>analyze(true).map_err(|_|error("Music analysis could not start on the CPU. The selected file can still be used with even cuts."))?,
        };
        if !result.status.success(){return Err(error("Beat analysis failed on the CPU. The selected file can still be used with even cuts."));}
        return Ok(([("content-type", "application/json")], result.stdout).into_response());
    }
    let mut slot = JOB.lock().map_err(|_| error("Encoder unavailable."))?;
    if action == "start" {
        if slot.is_some() {
            return Err(error("An export is already running."));
        }
        let nonce = crate::runtime::nonce::<16>().map_err(error)?;
        let id = nonce.iter().map(|b| format!("{b:02x}")).collect::<String>();
        let dir = std::env::temp_dir().join(format!("gaudo-{id}"));
        crate::runtime::private_dir(&dir).map_err(error)?;
        let (dimensions,frame_bytes)=match q.scale.unwrap_or(2){
            2=>("1920x1080",1920*1080*4),4=>("3840x2160",3840*2160*4),_=>return Err(error("Unsupported output size."))
        };
        let spawn = (|| -> std::io::Result<Child> {
            let mut cmd = crate::runtime::command(crate::runtime::helper("ffmpeg"));
            cmd.args([
                "-hide_banner",
                "-loglevel",
                "error",
                "-f",
                "rawvideo",
                "-pixel_format",
                "rgba",
                "-video_size",
                dimensions,
                "-framerate",
                "24",
                "-i",
                "pipe:0",
            ]);
            if !data.is_empty() {
                fs::write(dir.join("soundtrack.audio"), data)?;
                cmd.args([
                    "-ss",
                    &q.start.unwrap_or(0.).max(0.).to_string(),
                    "-i",
                ])
                .arg(dir.join("soundtrack.audio"))
                .args([
                    "-map",
                    "0:v",
                    "-map",
                    "1:a",
                    "-af",
                    &audio_filter(q.audio_length,q.audio_delay),
                    "-shortest",
                    "-c:a",
                    "aac",
                    "-b:a",
                    "192k",
                ]);
            }
            if let Some(duration)=q.duration.filter(|s| s.is_finite() && *s>0.) {
                cmd.args(["-t", &duration.to_string()]);
            }
            cmd.args([
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-crf",
                "20",
                "-pix_fmt",
                "yuv420p",
                "-threads",
                "4",
                "-movflags",
                "+faststart",
            ])
            .arg(dir.join("film.mp4"))
            .stdin(Stdio::piped())
            .spawn()
        })();
        let child = spawn.map_err(|e| {
            let _ = fs::remove_dir_all(&dir);
            error(e)
        })?;
        *slot = Some(Job {
            id: id.clone(),
            dir,
            child,
            frame_bytes,
            touched: Instant::now(),
        });
        return Ok(id.into_response());
    }
    let job = slot
        .as_mut()
        .filter(|j| Some(j.id.as_str()) == h.get("x-export").and_then(|x| x.to_str().ok()))
        .ok_or_else(|| error("Export session not found."))?;
    job.touched = Instant::now();
    if action == "frame" {
        let repeat = q.repeat.unwrap_or(1);
        if !(1..=240).contains(&repeat) || data.len() != job.frame_bytes {
            return Err(error("Invalid video frame."));
        }
        for _ in 0..repeat {
            job.child
                .stdin
                .as_mut()
                .ok_or_else(|| error("Export is finalizing."))?
                .write_all(&data)
                .map_err(error)?;
        }
        return Ok(StatusCode::NO_CONTENT.into_response());
    }
    if action == "cancel" {
        slot.take();
        return Ok(StatusCode::NO_CONTENT.into_response());
    }
    if action != "finish" {
        return Err(error("Unknown export operation."));
    }
    let id = job.id.clone();
    drop(job.child.stdin.take());
    let job = loop {
        let current = slot.as_mut().filter(|j| j.id == id)
            .ok_or_else(|| error("Export cancelled."))?;
        current.touched = Instant::now();
        if let Some(status) = current.child.try_wait().map_err(error)? {
            let finished = slot.take().unwrap();
            if !status.success() {
                return Err(error("FFmpeg could not finish encoding the film."));
            }
            break finished;
        }
        drop(slot);
        std::thread::sleep(Duration::from_millis(75));
        slot = JOB.lock().map_err(|_| error("Encoder unavailable."))?;
    };
    drop(slot);
    Ok((
        [("content-type", "video/mp4"), ("cache-control", "no-store")],
        axum::body::Body::from_stream(tokio_util::io::ReaderStream::new(
            tokio::fs::File::from_std(fs::File::open(job.dir.join("film.mp4")).map_err(error)?),
        )),
    )
        .into_response())
}
pub fn routes() -> Router<reqwest::Client> {
    std::thread::spawn(|| loop {
        std::thread::sleep(Duration::from_secs(60));
        if let Ok(mut slot) = JOB.lock() {
            if slot
                .as_ref()
                .is_some_and(|j| j.touched.elapsed() > Duration::from_secs(300))
            {
                slot.take();
            }
        }
    });
    Router::new()
        .route(
            "/api/export/{action}",
            post(
                |Path(action): Path<String>,
                 h: HeaderMap,
                 Query(q): Query<Options>,
                 data: Bytes| async move {
                    tokio::task::spawn_blocking(move || handle(action, h, q, data))
                        .await
                        .map_err(error)?
                },
            ),
        )
        .layer(DefaultBodyLimit::max(80 * 1024 * 1024))
}
