//! Read-only release checks. Updating the portable installation remains a user action.
use axum::{extract::State,http::HeaderMap,response::{IntoResponse,Response},Json};
use reqwest::Client;
use semver::Version;
use serde::Deserialize;
use serde_json::{json,Value};
use std::{sync::OnceLock,time::{Duration,Instant,SystemTime,UNIX_EPOCH}};
use crate::Failure;
const REPOSITORY:&str="https://github.com/net-attack/gaudo-face-movie";
static CACHE:OnceLock<tokio::sync::Mutex<Option<(Instant,Value)>>> = OnceLock::new();
#[derive(Deserialize,Default)]
pub struct Options{#[serde(default)] force:bool}
fn asset_name()->Option<&'static str>{
    if cfg!(all(target_os="windows",target_arch="x86_64")){Some("gaudo-windows-x64-portable.zip")}
    else if cfg!(all(target_os="linux",target_arch="x86_64")){Some("gaudo-linux-x86_64-portable.tar.gz")}
    else if cfg!(all(target_os="macos",target_arch="aarch64")){Some("gaudo-macos-arm64-portable.tar.gz")}
    else{None}
}
fn select_release<'a>(releases:&'a [Value],current:&Version)->Option<(&'a Value,Version)>{
    releases.iter().filter(|release|release["draft"]!=true && (!current.pre.is_empty() || release["prerelease"]!=true)).filter_map(|release|{
        let tag=release["tag_name"].as_str()?;
        let version=Version::parse(tag.strip_prefix('v').unwrap_or(tag)).ok()?;
        if version<=*current || current.pre.is_empty()&&!version.pre.is_empty(){return None;}
        Some((release,version))
    }).max_by(|a,b|a.1.cmp(&b.1))
}
fn result(releases:&[Value],current:&Version)->Value{
    let mut result=json!({"current":current.to_string(),"available":false,"release_url":format!("{REPOSITORY}/releases"),"checked_at":SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs()});
    if let Some((release,version))=select_release(releases,current){
        let tag=release["tag_name"].as_str().unwrap();
        result["available"]=true.into();result["latest"]=version.to_string().into();
        result["release_url"]=format!("{REPOSITORY}/releases/tag/{tag}").into();
        if let Some(name)=asset_name(){
            if let Some(url)=release["assets"].as_array().into_iter().flatten().find(|asset|asset["name"].as_str()==Some(name))
                .and_then(|asset|asset["browser_download_url"].as_str())
                .filter(|url|url.starts_with(&format!("{REPOSITORY}/releases/download/"))){
                result["download_url"]=url.into();result["asset_name"]=name.into();
            }
        }
    }
    result
}
pub async fn check(State(client):State<Client>,headers:HeaderMap,Json(options):Json<Options>)->Result<Response,Failure>{
    crate::local_request(&headers)?;
    let mut cache=CACHE.get_or_init(||tokio::sync::Mutex::new(None)).lock().await;
    if let Some((checked,value))=cache.as_ref(){
        if checked.elapsed()<Duration::from_secs(if options.force{15}else{600}){
            return Ok(([("cache-control","no-store")],Json(value.clone())).into_response());
        }
    }
    let current=Version::parse(env!("CARGO_PKG_VERSION")).expect("package version must be semver");
    let response=client.get("https://api.github.com/repos/net-attack/gaudo-face-movie/releases?per_page=30")
        .header("user-agent",format!("Gaudo/{}",env!("CARGO_PKG_VERSION"))).header("accept","application/vnd.github+json")
        .timeout(Duration::from_secs(8)).send().await;
    let value=match response{
        Ok(response) if response.status().is_success()=>match response.json::<Vec<Value>>().await{
            Ok(releases)=>result(&releases,&current),
            Err(_)=>json!({"current":current.to_string(),"available":false,"error":"GitHub returned an invalid release list."}),
        },
        _=>json!({"current":current.to_string(),"available":false,"error":"Could not check GitHub for updates. Please try again later."}),
    };
    *cache=Some((Instant::now(),value.clone()));
    Ok(([("cache-control","no-store")],Json(value)).into_response())
}
#[cfg(test)]
mod tests{
    use super::*;
    #[test]fn compares_alpha_versions_numerically(){
        let releases=json!([{"tag_name":"v0.0.1-alpha.9"},{"tag_name":"v0.0.1-alpha.10"},{"tag_name":"broken"},{"tag_name":"v9.0.0","draft":true}]);
        let found=select_release(releases.as_array().unwrap(),&Version::parse("0.0.1-alpha.8").unwrap()).unwrap();
        assert_eq!(found.1.to_string(),"0.0.1-alpha.10");
    }
    #[test]fn stable_installations_ignore_prereleases(){
        let releases=json!([{"tag_name":"v0.2.0-alpha.1"},{"tag_name":"v0.1.1"},{"tag_name":"v9.0.0","prerelease":true}]);
        let found=select_release(releases.as_array().unwrap(),&Version::parse("0.1.0").unwrap()).unwrap();
        assert_eq!(found.1.to_string(),"0.1.1");
    }
    #[test]fn never_offers_equal_or_older_versions(){
        assert!(select_release(&[json!({"tag_name":"v0.0.1-alpha.5"})],&Version::parse("0.0.1-alpha.5").unwrap()).is_none());
    }
    #[test]fn offers_only_the_matching_platform_archive_from_this_repository(){
        let Some(name)=asset_name() else{return};
        let url=format!("{REPOSITORY}/releases/download/v0.0.2/{name}");
        let current=Version::parse("0.0.1-alpha.5").unwrap();
        let release=json!({"tag_name":"v0.0.2","assets":[{"name":name,"browser_download_url":url}]});
        let update=result(&[release],&current);assert_eq!(update["download_url"],url);
        let bad=json!({"tag_name":"v0.0.2","assets":[{"name":name,"browser_download_url":"https://unrelated.invalid/download"}]});
        let update=result(&[bad],&current);assert_eq!(update["available"],true);assert!(update.get("download_url").is_none());
    }

}
