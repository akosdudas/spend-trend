use chrono::{Datelike, NaiveDate, NaiveDateTime};
use csv::{ReaderBuilder, StringRecord, WriterBuilder};
use rust_decimal::{prelude::ToPrimitive, Decimal};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{collections::{BTreeMap, HashMap}, env, fs, io::Write, path::{Component, Path, PathBuf}, str::FromStr};
use tauri::State;

const TRANSACTION_FIELDS: [&str; 7] = ["date", "amount", "currency", "type", "rawDescription", "category", "notes"];
const SUMMARY_FIELDS: [&str; 4] = ["type", "category", "currency", "amount"];
const REPO_ROOT: &str = env!("CARGO_MANIFEST_DIR");

#[derive(Clone)]
pub struct AppState { pub data_home: Option<PathBuf> }

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Transaction {
    pub date: String,
    pub amount: String,
    pub currency: String,
    #[serde(rename = "type")]
    pub kind: String,
    #[serde(default)] pub raw_description: String,
    #[serde(default)] pub category: String,
    #[serde(default)] pub notes: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BankProfile {
    pub name: String,
    pub default_currency: String,
    #[serde(default)] pub currency_column: Option<String>,
    pub delimiter: String,
    pub date_column: String,
    pub date_format: String,
    pub amount_column: String,
    pub decimal_separator: String,
    #[serde(default)] pub description_columns: Vec<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CategoryRule { pub pattern: String, #[serde(rename = "type")] pub kind: String, #[serde(default)] pub category: Option<String> }

fn home<'a>(state: &'a State<'_, AppState>) -> Result<&'a Path, String> {
    state.data_home.as_deref().ok_or_else(|| "No data home is configured. Pass --data-dir <path>, set SPEND_TREND_HOME, or write the data folder path to the app support pointer file.".to_string())
}

fn pointer_file() -> Option<PathBuf> {
    let home = dirs::home_dir()?;
    #[cfg(target_os = "macos")]
    { Some(home.join("Library/Application Support/spend-trend/location")) }
    #[cfg(not(target_os = "macos"))]
    { Some(home.join(".spend-trend/location")) }
}
fn legacy_pointer_file() -> Option<PathBuf> {
    let home=dirs::home_dir()?;
    #[cfg(target_os = "macos")]
    {Some(home.join("Library/Application Support/spend-trends/location"))}
    #[cfg(not(target_os = "macos"))]
    {Some(home.join(".spend-trends/location"))}
}

fn resolve_home() -> Option<PathBuf> {
    let args: Vec<String> = env::args().collect();
    let cli = args.windows(2).find(|p| p[0] == "--data-dir").map(|p| p[1].clone());
    let candidate = cli.or_else(|| env::var("SPEND_TREND_HOME").ok()).or_else(|| env::var("SPENDTRENDS_HOME").ok()).or_else(|| pointer_file().and_then(|p| fs::read_to_string(p).ok())).or_else(|| legacy_pointer_file().and_then(|p|fs::read_to_string(p).ok()))?;
    let raw=PathBuf::from(candidate.trim());
    let absolute=if raw.is_absolute(){raw}else{env::current_dir().ok()?.join(raw)};
    let p=resolve_path(&absolute);
    let manifest=PathBuf::from(REPO_ROOT);
    let repo_path=manifest.parent().unwrap_or(manifest.as_path());
    let repo = repo_path.canonicalize().unwrap_or_else(|_| PathBuf::from(repo_path));
    if p == repo || p.starts_with(&repo) { return None; }
    Some(p)
}
fn normalize_path(path:&Path)->PathBuf{
    let mut out=PathBuf::new();
    for component in path.components(){match component{Component::CurDir=>{},Component::ParentDir=>{out.pop();},other=>out.push(other.as_os_str())}}
    out
}
fn resolve_path(path:&Path)->PathBuf{
    let normalized=normalize_path(path);
    let mut ancestor=normalized.as_path();
    let mut suffix=Vec::new();
    while !ancestor.exists(){
        if let Some(name)=ancestor.file_name(){suffix.push(name.to_os_string());}
        match ancestor.parent(){Some(parent)=>ancestor=parent,None=>return normalized}
    }
    let mut out=ancestor.canonicalize().unwrap_or_else(|_|PathBuf::from(ancestor));
    for component in suffix.iter().rev(){out.push(component);}
    normalize_path(&out)
}

fn atomic_write(path: &Path, contents: &[u8]) -> Result<(), String> {
    let dir = path.parent().ok_or("Target has no parent directory")?;
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let mut tmp = tempfile::NamedTempFile::new_in(dir).map_err(|e| e.to_string())?;
    tmp.write_all(contents).map_err(|e| e.to_string())?;
    tmp.as_file().sync_all().map_err(|e| e.to_string())?;
    tmp.persist(path).map_err(|e| e.error.to_string())?;
    Ok(())
}

fn config_path(home: &Path, name: &str) -> PathBuf { home.join("config").join(name) }
fn read_json(home: &Path, name: &str, fallback: Value) -> Result<Value, String> {
    let p = config_path(home, name);
    if !p.exists() { return Ok(fallback); }
    serde_json::from_slice(&fs::read(p).map_err(|e| e.to_string())?).map_err(|e| format!("Invalid {name}: {e}"))
}
fn write_json(home: &Path, name: &str, value: &Value) -> Result<(), String> {
    let mut bytes = serde_json::to_vec_pretty(value).map_err(|e| e.to_string())?;
    bytes.push(b'\n');
    atomic_write(&config_path(home, name), &bytes)
}
fn csv_path(home: &Path, year: i32, name: &str) -> PathBuf { home.join("data").join(year.to_string()).join(name) }
fn record_value<'a>(row: &'a StringRecord, headers: &StringRecord, key: &str) -> &'a str {
    headers.iter().position(|h| h == key).and_then(|i| row.get(i)).unwrap_or("")
}
fn load_transactions_at(home: &Path, year: i32) -> Result<Vec<Transaction>, String> {
    let path = csv_path(home, year, "transactions.csv");
    if !path.exists() { return Ok(Vec::new()); }
    let mut reader = ReaderBuilder::new().flexible(true).from_path(path).map_err(|e| e.to_string())?;
    let headers = reader.headers().map_err(|e| e.to_string())?.clone();
    let mut rows = Vec::new();
    for row in reader.records() {
        let row = row.map_err(|e| e.to_string())?;
        rows.push(Transaction { date: record_value(&row, &headers, "date").into(), amount: record_value(&row, &headers, "amount").into(), currency: record_value(&row, &headers, "currency").into(), kind: record_value(&row, &headers, "type").into(), raw_description: record_value(&row, &headers, "rawDescription").into(), category: record_value(&row, &headers, "category").into(), notes: record_value(&row, &headers, "notes").into() });
    }
    Ok(rows)
}
fn save_transactions_at(home: &Path, year: i32, rows: &[Transaction]) -> Result<(), String> {
    let mut rows = rows.to_vec();
    rows.sort_by(|a, b| a.date.cmp(&b.date));
    let mut writer = WriterBuilder::new().has_headers(false).from_writer(Vec::new());
    writer.write_record(TRANSACTION_FIELDS).map_err(|e| e.to_string())?;
    for t in rows { writer.serialize(t).map_err(|e| e.to_string())?; }
    let bytes = writer.into_inner().map_err(|e| e.to_string())?;
    atomic_write(&csv_path(home, year, "transactions.csv"), &bytes)
}
fn year_state(home: &Path, year: i32) -> &'static str {
    if csv_path(home, year, "summary.csv").exists() { "summarized" }
    else if csv_path(home, year, "transactions.csv").exists() { "open" } else { "missing" }
}
fn years_at(home: &Path) -> Result<Vec<i32>, String> {
    let dir = home.join("data");
    if !dir.exists() { return Ok(Vec::new()); }
    let mut out = Vec::new();
    for item in fs::read_dir(dir).map_err(|e| e.to_string())? {
        let item = item.map_err(|e| e.to_string())?;
        if item.file_type().map_err(|e| e.to_string())?.is_dir() {
            if let Some(y) = item.file_name().to_str().and_then(|s| s.parse().ok()) { out.push(y); }
        }
    }
    out.sort(); Ok(out)
}

#[tauri::command]
fn app_info(state: State<AppState>) -> Result<Value, String> {
    match state.data_home.as_ref() {
        Some(path) => { fs::create_dir_all(path.join("config")).map_err(|e| e.to_string())?; fs::create_dir_all(path.join("data")).map_err(|e| e.to_string())?; Ok(json!({"dataHome":path.display().to_string(),"configured":true})) }
        None => Ok(json!({"dataHome":Value::Null,"configured":false,"pointerFile":pointer_file().map(|p|p.display().to_string())})),
    }
}
#[tauri::command]
fn list_years(state: State<AppState>) -> Result<Vec<Value>, String> { let h=home(&state)?; Ok(years_at(h)?.into_iter().map(|y|json!({"year":y,"state":year_state(h,y)})).collect()) }
#[tauri::command]
fn load_year(year: i32, state: State<AppState>) -> Result<Vec<Transaction>, String> {
    let h=home(&state)?;
    if year_state(h,year)=="summarized" { return Ok(Vec::new()); }
    load_transactions_at(h,year)
}
#[tauri::command]
fn save_year(year: i32, rows: Vec<Transaction>, state: State<AppState>) -> Result<(), String> {
    let h=home(&state)?;
    if year_state(h,year)=="summarized" { return Err(format!("Year {year} is closed. Reopen it before editing.")); }
    let mut by_year:HashMap<i32,Vec<Transaction>>=HashMap::new();
    for row in rows {let target=NaiveDate::parse_from_str(&row.date,"%Y-%m-%d").map_err(|e|e.to_string())?.year();by_year.entry(target).or_default().push(row);}
    for target in by_year.keys(){if *target!=year&&year_state(h,*target)=="summarized"{return Err(format!("Year {target} is closed. Reopen it before moving this transaction."));}}
    let current=by_year.remove(&year).unwrap_or_default();
    for (target,mut moved) in by_year {let mut existing=load_transactions_at(h,target)?;existing.append(&mut moved);save_transactions_at(h,target,&existing)?;}
    save_transactions_at(h,year,&current)
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all="camelCase")]
struct HistoricalSummary { year:i32, #[serde(rename="type")] kind:String, category:String, currency:String, amount:String }
#[tauri::command]
fn load_summary(year:i32,state:State<AppState>)->Result<Vec<HistoricalSummary>,String>{
    let path=csv_path(home(&state)?,year,"summary.csv");
    if !path.exists(){return Ok(Vec::new());}
    let mut reader=ReaderBuilder::new().from_path(path).map_err(|e|e.to_string())?;
    let headers=reader.headers().map_err(|e|e.to_string())?.clone();
    let mut out=Vec::new();
    for row in reader.records(){let row=row.map_err(|e|e.to_string())?;let amount=record_value(&row,&headers,"amount");if Decimal::from_str(amount).is_err(){continue;}out.push(HistoricalSummary{year,kind:record_value(&row,&headers,"type").into(),category:record_value(&row,&headers,"category").into(),currency:record_value(&row,&headers,"currency").into(),amount:amount.into()});}
    Ok(out)
}
#[tauri::command]
fn summary_warnings(year:i32,state:State<AppState>)->Result<Vec<String>,String>{
    let path=csv_path(home(&state)?,year,"summary.csv");
    if !path.exists(){return Ok(Vec::new());}
    let mut reader=ReaderBuilder::new().from_path(path).map_err(|e|e.to_string())?;
    let headers=reader.headers().map_err(|e|e.to_string())?.clone();
    let mut warnings=Vec::new();
    for (index,row) in reader.records().enumerate(){let row=row.map_err(|e|e.to_string())?;let amount=record_value(&row,&headers,"amount");if Decimal::from_str(amount).is_err(){warnings.push(format!("line {}: invalid amount {amount:?} for category {:?}",index+2,record_value(&row,&headers,"category")));}}
    Ok(warnings)
}

#[tauri::command]
fn load_profiles(state: State<AppState>) -> Result<Vec<BankProfile>, String> {
    let h=home(&state)?; profiles_from_value(read_json(h,"bank-profiles.json",json!([]))?)
}
fn profiles_from_value(v:Value)->Result<Vec<BankProfile>,String>{
    let cleaned:Vec<Value>=v.as_array().cloned().unwrap_or_default().into_iter().map(|mut x|{if let Some(o)=x.as_object_mut(){o.retain(|k,_|!k.starts_with('_'));}x}).collect();
    serde_json::from_value(Value::Array(cleaned)).map_err(|e|format!("Invalid bank profiles: {e}"))
}
#[tauri::command]
fn save_profiles(profiles: Vec<BankProfile>, state: State<AppState>) -> Result<(), String> {
    let h=home(&state)?; let v=serde_json::to_value(profiles).map_err(|e|e.to_string())?; write_json(h,"bank-profiles.json",&v)
}
#[tauri::command]
fn load_rules(state: State<AppState>) -> Result<Vec<CategoryRule>, String> {
    let h=home(&state)?; let v=read_json(h,"rules.json",json!([]))?;
    let cleaned: Vec<Value> = v.as_array().cloned().unwrap_or_default().into_iter().map(|mut x| { if let Some(o)=x.as_object_mut(){o.retain(|k,_|!k.starts_with('_'));} x }).collect();
    serde_json::from_value(Value::Array(cleaned)).map_err(|e|format!("Invalid rules: {e}"))
}
#[tauri::command]
fn save_rules(rules: Vec<CategoryRule>, state: State<AppState>) -> Result<(), String> {
    let h=home(&state)?; write_json(h,"rules.json",&serde_json::to_value(rules).map_err(|e|e.to_string())?)
}
fn groups_to_flat(value: &Value) -> Result<BTreeMap<String,String>,String> {
    let obj=value.as_object().ok_or("Groups must be a JSON object")?;
    let mut flat=BTreeMap::new();
    for (group,cats) in obj { for c in cats.as_array().ok_or("Each group must contain an array of categories")? { flat.insert(c.as_str().ok_or("Category must be text")?.to_string(),group.clone()); } }
    Ok(flat)
}
fn groups_to_disk(flat: &BTreeMap<String,String>) -> Value {
    let mut grouped:BTreeMap<String,Vec<String>>=BTreeMap::new();
    for (category,group) in flat { grouped.entry(group.clone()).or_default().push(category.clone()); }
    serde_json::to_value(grouped).unwrap_or_else(|_|json!({}))
}
#[tauri::command]
fn load_groups(state: State<AppState>) -> Result<BTreeMap<String,String>,String> { groups_to_flat(&read_json(home(&state)?,"category-groups.json",json!({}))?) }
#[tauri::command]
fn save_groups(groups: BTreeMap<String,String>, state: State<AppState>) -> Result<(),String> { write_json(home(&state)?,"category-groups.json",&groups_to_disk(&groups)) }
#[tauri::command]
fn load_views(state: State<AppState>) -> Result<Value,String> { read_json(home(&state)?,"saved-views.json",json!([])) }
#[tauri::command]
fn save_views(views: Value,state:State<AppState>)->Result<(),String>{write_json(home(&state)?,"saved-views.json",&views)}
#[tauri::command]
fn load_settings(state:State<AppState>)->Result<Value,String>{read_json(home(&state)?,"settings.json",json!({}))}
#[tauri::command]
fn save_settings(settings:Value,state:State<AppState>)->Result<(),String>{write_json(home(&state)?,"settings.json",&settings)}

fn normalize(s:&str)->String{s.split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase()}
fn parse_amount(s:&str, separator:&str)->Result<Decimal,String>{
    let cleaned=s.replace('+',"").chars().filter(|c|c.is_ascii_digit()||*c=='-'||separator.contains(*c)).collect::<String>();
    Decimal::from_str(&cleaned.replace(separator,".")).map(|amount|amount.normalize()).map_err(|e|e.to_string())
}
fn normalize_cell(raw:&str)->String{
    let mut value=raw.split_whitespace().collect::<Vec<_>>().join(" ");
    if value.starts_with('\'')&&value.ends_with('\'')&&value.len()>=2 {value=value[1..value.len()-1].split_whitespace().collect::<Vec<_>>().join(" ");}
    if value=="-" {String::new()} else {value}
}
#[derive(Serialize)] #[serde(rename_all="camelCase")] struct ImportError { line_number:usize, message:String }
#[derive(Serialize)] struct ImportResult { rows:Vec<Transaction>, errors:Vec<ImportError> }
#[tauri::command]
fn import_csv(profile_name:String, bytes:Vec<u8>, state:State<AppState>)->Result<ImportResult,String>{
    let h=home(&state)?;
    let profiles=profiles_from_value(read_json(h,"bank-profiles.json",json!([]))?)?;
    let profile=profiles.into_iter().find(|p|p.name==profile_name).ok_or("Unknown bank profile")?;
    let rules_value=read_json(h,"rules.json",json!([]))?;
    let rules:Vec<CategoryRule>=serde_json::from_value(Value::Array(rules_value.as_array().cloned().unwrap_or_default().into_iter().map(|mut x|{if let Some(o)=x.as_object_mut(){o.retain(|k,_|!k.starts_with('_'));}x}).collect())).map_err(|e|e.to_string())?;
    let text=String::from_utf8_lossy(&bytes).trim_start_matches('\u{feff}').to_string();
    let delimiter=profile.delimiter.as_bytes().first().copied().ok_or("Profile delimiter is empty")?;
    let mut reader=ReaderBuilder::new().delimiter(delimiter).from_reader(text.as_bytes());
    let headers=reader.headers().map_err(|e|e.to_string())?.clone();
    let locate=|name:&str|headers.iter().position(|x|x==name).ok_or_else(||format!("CSV is missing column {name:?}"));
    let date_i=locate(&profile.date_column)?; let amount_i=locate(&profile.amount_column)?;
    let currency_i=profile.currency_column.as_deref().map(locate).transpose()?;
    let desc_i=profile.description_columns.iter().map(|x|locate(x)).collect::<Result<Vec<_>,_>>()?;
    let mut result=ImportResult{rows:Vec::new(),errors:Vec::new()};
    for (idx,item) in reader.records().enumerate(){
        let row=item.map_err(|e|e.to_string())?;
        let get=|i:usize|normalize_cell(row.get(i).unwrap_or(""));
        let parsed=(||->Result<Transaction,String>{
            let raw_date=get(date_i);
            let date=NaiveDate::parse_from_str(&raw_date,&profile.date_format).or_else(|_|NaiveDateTime::parse_from_str(&raw_date,&profile.date_format).map(|d|d.date())).map_err(|e|e.to_string())?;
            let amount=parse_amount(&get(amount_i),&profile.decimal_separator)?;
            let currency=currency_i.map(|i|get(i)).unwrap_or_else(||profile.default_currency.clone());
            let description=desc_i.iter().map(|i|get(*i)).filter(|s|!s.is_empty()).collect::<Vec<_>>().join(" ");
            let mut category=String::new(); let mut kind=if amount.is_sign_negative(){"expense"}else{"income"}.to_string();
            let mut best:Option<&CategoryRule>=None;
            for rule in &rules {let pattern=normalize(&rule.pattern);if !pattern.is_empty()&&normalize(&description).contains(&pattern)&&best.map(|old|pattern.len()>normalize(&old.pattern).len()).unwrap_or(true){best=Some(rule);}}
            if let Some(rule)=best { if rule.kind=="skip" { kind="skip".into(); } else {kind=rule.kind.clone();category=rule.category.clone().unwrap_or_default();} }
            Ok(Transaction{date:date.to_string(),amount:amount.to_string(),currency,kind,raw_description:description,category,notes:String::new()})
        })();
        match parsed {Ok(t)=>result.rows.push(t),Err(e)=>result.errors.push(ImportError{line_number:idx+2,message:e})}
    }
    Ok(result)
}
#[tauri::command]
fn commit_rows(rows:Vec<Transaction>,state:State<AppState>)->Result<(),String>{
    let h=home(&state)?; let mut by_year:HashMap<i32,Vec<Transaction>>=HashMap::new();
    for t in rows.into_iter().filter(|r|r.kind!="skip") { let y=NaiveDate::parse_from_str(&t.date,"%Y-%m-%d").map_err(|e|e.to_string())?.year(); if year_state(h,y)=="summarized" {return Err(format!("Year {y} is closed. Reopen it before importing."));} by_year.entry(y).or_default().push(t); }
    for (y,mut new_rows) in by_year { let mut all=load_transactions_at(h,y)?;all.append(&mut new_rows);save_transactions_at(h,y,&all)?; }
    Ok(())
}
#[tauri::command]
fn close_year(year:i32,state:State<AppState>)->Result<(),String>{
    let h=home(&state)?;
    if year_state(h,year)=="summarized"{return Err(format!("Year {year} is already closed."));}
    if year_state(h,year)!="open"{return Err(format!("Year {year} has no transaction file to close."));}
    let rows=load_transactions_at(h,year)?; let mut sums:BTreeMap<(String,String,String),Decimal>=BTreeMap::new();
    for r in rows {let amount=Decimal::from_str(&r.amount).map_err(|e|e.to_string())?.abs();*sums.entry((r.kind,r.category,r.currency)).or_default()+=amount;}
    let path=csv_path(h,year,"summary.csv"); let mut w=WriterBuilder::new().from_writer(Vec::new());w.write_record(SUMMARY_FIELDS).map_err(|e|e.to_string())?;
    for ((kind,category,currency),amount) in sums {w.write_record([kind,category,currency,amount.to_string()]).map_err(|e|e.to_string())?;}
    let bytes=w.into_inner().map_err(|e|e.to_string())?;atomic_write(&path,&bytes)?;
    let snapshot=csv_path(h,year,"groups.json");if !snapshot.exists(){let map=groups_to_flat(&read_json(h,"category-groups.json",json!({}))?)?;atomic_write(&snapshot,&serde_json::to_vec_pretty(&groups_to_disk(&map)).map_err(|e|e.to_string())?)?;}
    Ok(())
}
#[tauri::command]
fn reopen_year(year:i32,state:State<AppState>)->Result<(),String>{let p=csv_path(home(&state)?,year,"summary.csv");if p.exists(){fs::remove_file(p).map_err(|e|e.to_string())?;}Ok(())}

#[derive(Serialize)]#[serde(rename_all="camelCase")]struct Point{label:String,amount:f64,currency:String,year:i32}
fn groups_for_year(home:&Path,year:i32)->Result<BTreeMap<String,String>,String>{
    let snapshot=csv_path(home,year,"groups.json");
    if year_state(home,year)=="summarized"&&snapshot.exists(){let value:Value=serde_json::from_slice(&fs::read(snapshot).map_err(|e|e.to_string())?).map_err(|e|e.to_string())?;groups_to_flat(&value)}
    else {groups_to_flat(&read_json(home,"category-groups.json",json!({}))?)}
}
fn analysis_label(group_by:&str,kind:&str,category:&str,currency:&str,date:Option<&str>,groups:&BTreeMap<String,String>)->String{
    match group_by {
        "type"=>kind.to_string(),
        "currency"=>currency.to_string(),
        "group" if kind=="expense"=>groups.get(category).cloned().unwrap_or_else(||"Rest".into()),
        "group"=>category.to_string(),
        "month"=>date.and_then(|d|NaiveDate::parse_from_str(d,"%Y-%m-%d").ok()).map(|d|d.format("%Y-%m").to_string()).unwrap_or_else(||"Annual".into()),
        "year"=>date.and_then(|d|NaiveDate::parse_from_str(d,"%Y-%m-%d").ok()).map(|d|d.year().to_string()).unwrap_or_else(||"Annual".into()),
        "merchant"=>category.to_lowercase(),
        _=>category.to_string(),
    }
}
#[tauri::command]
fn analyze(group_by:String,state:State<AppState>)->Result<Vec<Point>,String>{
    let h=home(&state)?;let mut groups:BTreeMap<(String,String,i32),Decimal>=BTreeMap::new();
    for y in years_at(h)? {
        let year_groups=groups_for_year(h,y)?;
        if year_state(h,y)=="open" {for t in load_transactions_at(h,y)? {let amount=Decimal::from_str(&t.amount).map_err(|e|e.to_string())?;let merchant=normalize(&t.raw_description);let category=if group_by=="merchant"{merchant.as_str()}else{t.category.as_str()};let label=analysis_label(&group_by,&t.kind,category,&t.currency,Some(&t.date),&year_groups);*groups.entry((label,t.currency,y)).or_default()+=amount;}}
        else if year_state(h,y)=="summarized" {let path=csv_path(h,y,"summary.csv");let mut rdr=ReaderBuilder::new().from_path(path).map_err(|e|e.to_string())?;let headers=rdr.headers().map_err(|e|e.to_string())?.clone();for row in rdr.records(){let row=row.map_err(|e|e.to_string())?;let kind=record_value(&row,&headers,"type");let cat=record_value(&row,&headers,"category");let cur=record_value(&row,&headers,"currency").to_string();let amount=Decimal::from_str(record_value(&row,&headers,"amount")).unwrap_or_default();let label=analysis_label(&group_by,kind,cat,&cur,None,&year_groups);*groups.entry((label,cur,y)).or_default()+=if kind=="expense"{-amount}else{amount};}}
    }
    Ok(groups.into_iter().map(|((label,currency,year),amount)|Point{label,amount:amount.to_f64().unwrap_or(0.0),currency,year}).collect())
}

pub fn run() {
    let state=AppState{data_home:resolve_home()};
    tauri::Builder::default().plugin(tauri_plugin_dialog::init()).manage(state).invoke_handler(tauri::generate_handler![app_info,list_years,load_year,save_year,load_summary,summary_warnings,load_profiles,save_profiles,load_rules,save_rules,load_groups,save_groups,load_views,save_views,load_settings,save_settings,import_csv,commit_rows,close_year,reopen_year,analyze]).run(tauri::generate_context!()).expect("error while running spend-trend");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn amount_parser_handles_decimal_separator_and_currency_noise() {
        assert_eq!(parse_amount("-1.234,56 EUR", ",").unwrap().to_string(), "-1234.56");
        assert_eq!(parse_amount("+42.10", ".").unwrap().to_string(), "42.1");
        assert!(parse_amount("not an amount", ".").is_err());
    }

    #[test]
    fn profile_cell_normalization_matches_import_contract() {
        assert_eq!(normalize_cell("  '  Card   purchase '  "), "Card purchase");
        assert_eq!(normalize_cell("-"), "");
    }

    #[test]
    fn group_first_json_round_trips_to_category_lookup() {
        let value = json!({"Housing": ["rent", "utilities"], "Food": ["groceries"]});
        let flat = groups_to_flat(&value).unwrap();
        assert_eq!(flat.get("rent").map(String::as_str), Some("Housing"));
        assert_eq!(groups_to_disk(&flat), value);
    }

    #[test]
    fn safe_transaction_storage_preserves_contract_columns_and_sorts() {
        let temp = tempfile::tempdir().unwrap();
        let rows = vec![
            Transaction { date:"2025-02-01".into(), amount:"-2.00".into(), currency:"EUR".into(), kind:"expense".into(), raw_description:"Later".into(), category:"food".into(), notes:String::new() },
            Transaction { date:"2025-01-02".into(), amount:"10".into(), currency:"EUR".into(), kind:"income".into(), raw_description:"Earlier".into(), category:"salary".into(), notes:"note".into() },
        ];
        save_transactions_at(temp.path(), 2025, &rows).unwrap();
        let content = fs::read_to_string(csv_path(temp.path(), 2025, "transactions.csv")).unwrap();
        assert!(content.starts_with("date,amount,currency,type,rawDescription,category,notes\n"));
        let loaded = load_transactions_at(temp.path(), 2025).unwrap();
        assert_eq!(loaded[0].date, "2025-01-02");
        assert_eq!(loaded[1].raw_description, "Later");
    }
}
