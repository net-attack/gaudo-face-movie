//! Resolve QuickConnect without ever sending DSM credentials to discovery servers.
use reqwest::{Client, Url};
use serde_json::{json, Value};
use std::time::Duration;

pub fn direct(input:&str)->Result<Url,String>{
    let url=Url::parse(input).map_err(|_|"Enter a complete NAS address starting with http:// or https://.".to_owned())?;
    if !matches!(url.scheme(),"http"|"https") || url.host().is_none() || !url.username().is_empty()
        || url.password().is_some() || url.path()!="/" || url.query().is_some() || url.fragment().is_some() {
        return Err("Use the NAS address with its port, without a path or embedded credentials.".into());
    }
    Ok(url)
}
fn valid_id(id:&str)->bool { (2..=64).contains(&id.len()) && id.bytes().all(|c|c.is_ascii_alphanumeric()||c==b'-'||c==b'_') }
pub fn id(input:&str)->Option<String>{
    if valid_id(input) { return Some(input.to_owned()); }
    let url=Url::parse(input).ok()?;
    let host=url.host_str()?;
    if !url.username().is_empty() || url.password().is_some() || url.query().is_some() || url.fragment().is_some(){return None;}
    let value=if host=="quickconnect.to" {url.path().trim_matches('/').to_owned()}
        else if host.ends_with(".quickconnect.to") && host!="global.quickconnect.to" {host.split('.').next()?.to_owned()}
        else{return None};
    valid_id(&value).then_some(value)
}
fn candidate(host:&str,port:u64)->Option<Url>{
    if host.is_empty() || host=="NULL" || port==0 || port>65535 || host.contains(['/', '@', '?', '#']) {return None;}
    let mut url=Url::parse("https://placeholder/").ok()?;url.set_host(Some(host)).ok()?;url.set_port(Some(port as u16)).ok()?;Some(url)
}
fn candidates(info:&Value)->Vec<Url>{
    let port=info["service"]["port"].as_u64().unwrap_or(5001);
    let external=info["service"]["ext_port"].as_u64().unwrap_or(port);
    let mut urls=Vec::new();
    for key in ["lan","lanv6"] {
        for host in info["smartdns"][key].as_array().into_iter().flatten().filter_map(Value::as_str).take(16) {
            if let Some(url)=candidate(host,port){urls.push(url);}
        }
    }
    for key in ["fqdn","ddns"] {
        if let Some(host)=info["server"][key].as_str(){for port in [port,external]{if let Some(url)=candidate(host,port){urls.push(url);}}}
    }
    if let Some(host)=info["smartdns"]["host"].as_str(){if let Some(url)=candidate(host,external){urls.push(url);}}
    urls.dedup();urls.truncate(20);urls
}
async fn matches(client:&Client,base:&Url,expected:&str)->bool{
    let result=client.get(base.join("/webman/pingpong.cgi?action=cors&quickconnect=true").unwrap())
        .timeout(Duration::from_secs(3)).send().await;
    let Ok(response)=result else {return false};
    let Ok(data)=response.json::<Value>().await else{return false};
    data["success"]==true && data["ezid"].as_str()==Some(expected)
}
pub async fn resolve(client:&Client,input:&str)->Result<Url,String>{
    let Some(id)=id(input) else{return direct(input)};
    let payload=|command:&str|json!([{"version":1,"command":command,"stop_when_error":false,
        "stop_when_success":false,"id":"dsm_portal_https","serverID":id,"is_gofile":false}]);
    let data:Value=client.post("https://global.quickconnect.to/Serv.php").json(&payload("get_server_info"))
        .timeout(Duration::from_secs(12)).send().await.map_err(|_|"QuickConnect could not be reached. Check your internet connection.".to_owned())?
        .json().await.map_err(|_|"QuickConnect returned an invalid response.".to_owned())?;
    let info=if data.is_array(){&data[0]}else{&data};
    if info["errno"]!=0 {return Err("QuickConnect ID unavailable. Check the ID and that DSM access is enabled in QuickConnect.".into());}
    let server_id=info["server"]["serverID"].as_str().ok_or("QuickConnect did not return a NAS identifier.")?;
    let expected=format!("{:x}",md5::compute(server_id));
    // Probe only verified HTTPS endpoints; never disable certificate checks or downgrade to HTTP.
    let mut tasks=tokio::task::JoinSet::new();
    for base in candidates(info){let client=client.clone();let expected=expected.clone();tasks.spawn(async move{let valid=matches(&client,&base,&expected).await;(base,valid)});}
    while let Some(result)=tasks.join_next().await{if let Ok((base,true))=result{tasks.abort_all();return Ok(base);}}
    let region=info["env"]["relay_region"].as_str().filter(|s|!s.is_empty()&&s.bytes().all(|c|c.is_ascii_alphanumeric()||c==b'-'))
        .ok_or("QuickConnect did not provide an HTTPS relay. Use the local NAS address.")?;
    let control=info["env"]["control_host"].as_str().filter(|host|host.ends_with(".quickconnect.to")&&!host.contains(['/', '@', ':']))
        .unwrap_or("global.quickconnect.to");
    let tunnel:Value=client.post(format!("https://{control}/Serv.php")).json(&payload("request_tunnel"))
        .timeout(Duration::from_secs(15)).send().await.map_err(|_|"QuickConnect could not establish a relay.".to_owned())?
        .json().await.map_err(|_|"QuickConnect returned an invalid relay response.".to_owned())?;
    let tunnel=if tunnel.is_array(){&tunnel[0]}else{&tunnel};
    if tunnel["errno"]!=0{return Err("QuickConnect relay unavailable. Enable relay service and DSM access in your NAS QuickConnect settings.".into());}
    let relay=Url::parse(&format!("https://{id}.{region}.quickconnect.to/")).map_err(|_|"Invalid QuickConnect address.")?;
    if matches(client,&relay,&expected).await{return Ok(relay);}
    Err("The QuickConnect connection could not be verified. Check DSM access in QuickConnect or use the local NAS address.".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn accepts_ids_and_portal_links(){
        for input in ["my-nas","https://quickconnect.to/my-nas","https://my-nas.de7.quickconnect.to/"]{assert_eq!(id(input).as_deref(),Some("my-nas"));}
        for input in ["https://quickconnect.to/other/path","https://user:pass@my-nas.quickconnect.to/","https://nas.example/"]{assert!(id(input).is_none());}
    }
    #[test] fn rejects_credentials_and_paths(){for input in ["ftp://nas/","https://u:p@nas/","https://nas/photo","https://nas/?token=x"]{assert!(direct(input).is_err());}}
    #[test] fn only_https_candidates(){
        let info=json!({"service":{"port":5001,"ext_port":8443},"server":{"fqdn":"nas.example","ddns":"NULL"},"smartdns":{"lan":["192-168-1-2.my-nas.direct.quickconnect.to"]}});
        let urls=candidates(&info);assert_eq!(urls.len(),3);assert!(urls.iter().all(|url|url.scheme()=="https"));
    }
}
