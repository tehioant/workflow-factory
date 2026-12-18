use super::*;
use std::path::Path;

fn initialize_storage(directory: &Path, inspecting: bool) -> Result<(), Error> {
    let store = Store::open(directory)?;
    if inspecting {
        let definition: Definition =
            serde_json::from_str(include_str!("../../scripts/native-inspection-fixture.json"))
                .map_err(|_| Error::Validation {
                    message: "Bundled native inspection definition is invalid".into(),
                })?;
        store.save(SaveDefinition {
            definition,
            expected_revision: None,
        })?;
        return Ok(());
    }
    store.withhold_unfinished_runs()?;
    store.reset_shutdown()
}

pub(super) fn run() {
    // The launcher checks the complete flag in the binary. Keep LLVM from
    // folding the comparison into separate immediate constants.
    let inspecting = std::env::args_os()
        .nth(1)
        .is_some_and(|arg| arg == std::hint::black_box("--wf-native-inspection-v1"));
    let builder = tauri::Builder::default()
        .setup(move |app| {
            app.manage(Arc::new(ActiveRuns::default()));
            app.manage(WorkerPermits(Arc::new(tokio::sync::Semaphore::new(8))));
            app.manage(Arc::new(signin_host::SignIn(std::sync::Mutex::new(None))));
            app.manage(RuntimeGate(Arc::new(tokio::sync::Semaphore::new(1))));
            let directory = app.path().app_data_dir()?;
            if inspecting {
                if directory.as_os_str() != "/profile/data/com.workflowfactory.desktop" {
                    return Err("Use the native inspection launcher; no app data was opened".into());
                }
                // Refuse to open any existing profile, even at the disposable path.
                std::fs::create_dir(&directory)?;
            } else {
                std::fs::create_dir_all(&directory)?;
            }
            #[cfg(unix)]
            if !lifecycle::own(app.handle(), &directory)? {
                std::process::exit(0);
            }
            #[cfg(not(unix))]
            return Err("Desktop data ownership unavailable on this platform".into());
            app.manage(lifecycle::Lifecycle::default());
            initialize_storage(&directory, inspecting).map_err(|_| {
                if inspecting {
                    "Synthetic inspection storage initialization failed"
                } else {
                    "Startup storage reconciliation failed; execution withheld"
                }
            })?;
            app.manage(Database {
                directory,
                gate: Arc::new(tokio::sync::Semaphore::new(1)),
            });
            tauri::WebviewWindowBuilder::new(
                app,
                "main",
                tauri::WebviewUrl::App("index.html".into()),
            )
            .title(if inspecting {
                "Workflow Factory Desktop — Synthetic inspection"
            } else {
                "Workflow Factory Desktop"
            })
            .inner_size(1080.0, 720.0)
            .min_inner_size(640.0, 480.0)
            .on_navigation(|url| {
                url.host_str() == Some("localhost") && url.scheme() == "tauri"
                    || url.host_str() == Some("tauri.localhost") && url.scheme() == "http"
            })
            .build()?;
            let quit = tauri::menu::MenuItem::with_id(
                app,
                "safe-quit",
                "Quit Workflow Factory…",
                true,
                Some("CmdOrCtrl+Q"),
            )?;
            app.set_menu(tauri::menu::Menu::with_items(app, &[&quit])?)?;
            Ok(())
        })
        .on_menu_event(|app, event| {
            if event.id().as_ref() == "safe-quit" {
                lifecycle::request(app);
            }
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                lifecycle::request(window.app_handle());
            }
            if matches!(event, tauri::WindowEvent::Destroyed) {
                inspection_host::release(window.label());
            }
        });
    let builder = if inspecting {
        builder.invoke_handler(tauri::generate_handler![
            list_definitions,
            load_definition,
            list_configurations,
            run_status,
            queue_status,
            list_run_history,
            lifecycle::shutdown_preview,
            lifecycle::shutdown_confirm,
            lifecycle::shutdown_finish,
        ])
    } else {
        builder.invoke_handler(tauri::generate_handler![
            provider_descriptors,
            provider_readiness,
            inspection_commands::inspect_workflow,
            inspection_commands::inspect_subscribe,
            inspection_commands::inspect_page,
            inspection_commands::inspect_close,
            inspection_commands::inspect_artifacts,
            inspection_commands::inspect_artifact,
            lifecycle::shutdown_preview,
            lifecycle::shutdown_confirm,
            lifecycle::shutdown_finish,
            list_definitions,
            load_definition,
            save_definition,
            prepare_inputs,
            list_configurations,
            save_configuration,
            delete_configuration,
            auth_readiness,
            runtime_readiness,
            runtime_setup_plan,
            queue_status,
            queue_settings,
            save_queue_settings,
            authorize_run,
            start_run,
            run_status,
            retry_run_output,
            retry_run_cleanup,
            list_run_history,
            run_detail,
            stop_run,
            managed_session_status,
            open_session_sign_in,
            begin_session_sign_in,
            read_session_sign_in,
            cancel_session_sign_in,
            retire_session_sign_in
        ])
    };
    builder
        .build(tauri::generate_context!())
        .expect("desktop host initialization failed")
        .run(|app, event| {
            if let tauri::RunEvent::ExitRequested { api, .. } = event {
                if !app
                    .state::<lifecycle::Lifecycle>()
                    .approved
                    .swap(false, std::sync::atomic::Ordering::AcqRel)
                {
                    api.prevent_exit();
                    lifecycle::request(app);
                }
            }
        });
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::os::unix::fs::{DirBuilderExt, PermissionsExt};
    use workflow_engine::runs::history::HistoryReader;

    #[test]
    fn inspection_storage_saves_only_a_new_synthetic_definition() {
        let root = std::env::temp_dir().join(format!("wf-inspection-store-{}", std::process::id()));
        std::fs::DirBuilder::new()
            .mode(0o700)
            .create(&root)
            .unwrap();
        let ordinary = root.join("ordinary");
        initialize_storage(&ordinary, false).unwrap();
        assert!(Store::open(&ordinary).unwrap().list().unwrap().is_empty());

        let directory = root.join("inspection");
        initialize_storage(&directory, true).unwrap();
        let database = directory.join("definitions.sqlite3");
        let mode = |p: &Path| p.metadata().unwrap().permissions().mode() & 0o777;
        assert_eq!(mode(&directory), 0o700);
        assert_eq!(mode(&database), 0o600);
        let store = Store::open(&directory).unwrap();
        let [saved]: [SavedDefinition; 1] = store.list().unwrap().try_into().unwrap();
        assert_eq!(saved.revision, 1);
        assert_eq!(saved.definition.schema_version, 1);
        assert_eq!(saved.definition.id, "1ca8bc2e-e69b-4b13-87ae-5ad44b5874ee");
        assert_eq!(saved.definition.name, "SYNTHETIC — Native inspection");
        assert_eq!(store.load(&saved.definition.id).unwrap(), saved);
        let [first, second] = saved.definition.blocks.as_slice() else {
            panic!("expected two synthetic blocks");
        };
        assert_eq!(first.name, "Collect example");
        assert_eq!(second.name, "Summarize example");
        assert!(first.configuration_id.is_none() && second.configuration_id.is_none());
        let [edge] = saved.definition.connections.as_slice() else {
            panic!("expected one synthetic connection");
        };
        assert_eq!((&edge.source, &edge.target), (&first.id, &second.id));
        assert!(store.list_configurations().unwrap().is_empty());
        let history = HistoryReader::open(&directory).unwrap();
        assert!(history.run_status(None).unwrap().is_none());
        assert!(history.queue_status().unwrap().entries.is_empty());
        let sessions = store.managed_session_status().unwrap();
        assert_eq!((sessions.available, sessions.withheld), (0, 0));

        let before = std::fs::read(&database).unwrap();
        assert!(matches!(
            initialize_storage(&directory, true),
            Err(Error::Conflict { .. })
        ));
        assert_eq!(std::fs::read(&database).unwrap(), before);
        drop(history);
        std::fs::remove_dir_all(&root).unwrap();
    }
}
