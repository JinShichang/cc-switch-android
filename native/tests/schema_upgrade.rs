//! Upgrade an existing on-disk Android schema-27 profile through the real startup.
//! Separate child processes model two APK launches without resetting global state.
use cc_switch_android_core::{api, platform};
use rusqlite::{types::Value, Connection};
use std::{path::Path, process::Command, sync::Arc};

struct NoDocuments;
impl platform::Documents for NoDocuments {
    fn read(&self, _: &str) -> std::io::Result<Option<Vec<u8>>> { Ok(None) }
    fn write(&self, _: &str, _: &[u8]) -> std::io::Result<()> { panic!("database upgrade must not publish client files") }
    fn delete(&self, _: &str) -> std::io::Result<()> { panic!("database upgrade must not delete client files") }
    fn emit(&self, _: &str, _: &str) {}
}

fn launch(home: &Path) {
    let status = Command::new(std::env::current_exe().unwrap())
        .args(["--exact", "schema_27_to_31_preserves_codex_data", "--nocapture"])
        .env("CCSWITCH_SCHEMA_UPGRADE_CHILD_HOME", home)
        .status().unwrap();
    assert!(status.success(), "profile startup child failed");
}

fn rows(conn: &Connection, query: &str) -> Vec<Vec<Value>> {
    let mut stmt = conn.prepare(query).unwrap();
    let width = stmt.column_count();
    stmt.query_map([], |row| (0..width).map(|i| row.get(i)).collect())
        .unwrap().collect::<Result<_, _>>().unwrap()
}

#[test]
fn schema_27_to_31_preserves_codex_data() {
    if let Some(home) = std::env::var_os("CCSWITCH_SCHEMA_UPGRADE_CHILD_HOME") {
        let bootstrap = api::initialize(home.into(), Arc::new(NoDocuments), serde_json::Value::Null).unwrap();
        assert_eq!(bootstrap["backendVersion"], "4.0.49");
        return;
    }
    let temp = tempfile::tempdir().unwrap();
    launch(temp.path());
    let db_path = temp.path().join(".cc-switch/cc-switch.db");
    let conn = Connection::open(&db_path).unwrap();
    assert_eq!(conn.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0)).unwrap(), 31);

    // Recreate the schema-27 shape, including the old proxy CHECK constraint.
    for table in ["mcp_servers", "skills"] {
        for column in ["enabled_codebuddy", "enabled_zcode", "enabled_qoder"] {
            conn.execute_batch(&format!("ALTER TABLE {table} DROP COLUMN {column};")).unwrap();
        }
    }
    let ddl: String = conn.query_row("SELECT sql FROM sqlite_master WHERE name='proxy_config'", [], |r| r.get(0)).unwrap();
    let old_ddl = ddl.replace(",'agy'", "");
    assert_ne!(old_ddl, ddl);
    conn.execute_batch("ALTER TABLE proxy_config RENAME TO proxy_config_before;").unwrap();
    conn.execute_batch(&old_ddl).unwrap();
    conn.execute_batch("INSERT INTO proxy_config SELECT * FROM proxy_config_before WHERE app_type!='agy'; DROP TABLE proxy_config_before; PRAGMA user_version=27;").unwrap();
    conn.execute_batch(r#"
        INSERT INTO providers(id,app_type,name,settings_config,meta,is_current,in_failover_queue,sort_index,notes)
        VALUES('upgrade-fixture','codex','Preserved provider','{"config":"model = \"fixture-model\""}','{"androidFixture":true}',1,1,7,'User note');
        INSERT INTO provider_endpoints(provider_id,app_type,url,added_at) VALUES('upgrade-fixture','codex','https://fixture.invalid/v1',123);
        INSERT INTO mcp_servers(id,name,server_config,enabled_codex) VALUES('upgrade-fixture','Preserved MCP','{"command":"fixture"}',1);
        INSERT INTO skills(id,name,directory,enabled_codex,content_hash) VALUES('upgrade-fixture','Preserved skill','fixture-dir',1,'fixture-hash');
        INSERT INTO prompts(id,app_type,name,content,enabled) VALUES('upgrade-fixture','codex','Preserved prompt','User prompt',1);
        INSERT INTO settings(key,value) VALUES('android_upgrade_fixture','preserved');
        INSERT INTO model_pricing(model_id,display_name,input_cost_per_million,output_cost_per_million) VALUES('upgrade-fixture','Custom price','1.23','4.56');
        INSERT INTO proxy_request_logs(request_id,provider_id,app_type,model,input_tokens,output_tokens,total_cost_usd,latency_ms,status_code,created_at)
        VALUES('upgrade-fixture','upgrade-fixture','codex','fixture-model',123,45,'0.456',789,200,1796558400);
        UPDATE proxy_config SET enabled=1,auto_failover_enabled=1,max_retries=7,listen_port=23456,default_cost_multiplier='2.5' WHERE app_type='codex';
    "#).unwrap();
    let targets = [
        ("providers", "id='upgrade-fixture'"),
        ("provider_endpoints", "provider_id='upgrade-fixture'"),
        ("mcp_servers", "id='upgrade-fixture'"),
        ("skills", "id='upgrade-fixture'"),
        ("prompts", "id='upgrade-fixture'"),
        ("settings", "key='android_upgrade_fixture'"),
        ("model_pricing", "model_id='upgrade-fixture'"),
        ("proxy_request_logs", "request_id='upgrade-fixture'"),
        ("proxy_config", "app_type='codex'"),
    ];
    let snapshots: Vec<_> = targets.iter().map(|(table, condition)| {
        let columns = rows(&conn, &format!("PRAGMA table_info({table})")).into_iter().map(|row| {
            let Value::Text(name) = &row[1] else { panic!("column name") };
            format!("\"{name}\"")
        }).collect::<Vec<_>>().join(",");
        let query = format!("SELECT {columns} FROM {table} WHERE {condition}");
        let before = rows(&conn, &query);
        assert_eq!(before.len(), 1, "fixture row missing in {table}");
        (query, before)
    }).collect();
    conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);").unwrap();
    drop(conn);

    launch(temp.path());
    let conn = Connection::open(&db_path).unwrap();
    assert_eq!(conn.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0)).unwrap(), 31);
    for (query, before) in snapshots { assert_eq!(rows(&conn, &query), before, "upgrade changed user data: {query}"); }
    for table in ["mcp_servers", "skills"] {
        assert_eq!(rows(&conn, &format!("SELECT enabled_codex,enabled_codebuddy,enabled_zcode,enabled_qoder FROM {table} WHERE id='upgrade-fixture'")), vec![vec![Value::Integer(1),Value::Integer(0),Value::Integer(0),Value::Integer(0)]]);
    }
    assert!(rows(&conn, "PRAGMA foreign_key_check").is_empty());
    assert_eq!(rows(&conn, "PRAGMA integrity_check"), vec![vec![Value::Text("ok".into())]]);
    let backups = std::fs::read_dir(temp.path().join(".cc-switch/backups")).unwrap()
        .filter_map(Result::ok).map(|entry| entry.path())
        .filter(|path| path.extension().is_some_and(|extension| extension == "db"))
        .collect::<Vec<_>>();
    assert!(!backups.is_empty(), "upgrade must create its pre-migration database backup");
    assert!(backups.iter().any(|path| {
        Connection::open(path).unwrap().query_row("PRAGMA user_version", [], |row| row.get::<_, i64>(0)).unwrap() == 27
    }), "pre-migration backup retains the schema-27 database");
    println!("PASS real profile startup migrates schema 27 to 31, preserving all seeded Codex data and SQLite integrity without SAF writes");
}
