//! Les claviers MIDI : tous ceux qui sont branchés jouent la piste choisie, sans réglage.
use gwerr_engine::{midi, mixer::Message};
use midir::{Ignore, MidiInput, MidiInputConnection};
use rtrb::Producer;
use std::{
    collections::HashMap,
    sync::{
        atomic::{AtomicU32, Ordering::Relaxed},
        Arc, Mutex,
    },
    time::Duration,
};

#[derive(Default)]
pub struct Keyboards {
    pub names: Mutex<Vec<String>>,
    /// Compte les messages reçus : l'interface en fait un témoin d'activité.
    pub heard: AtomicU32,
}

pub fn start(outbox: Arc<Mutex<Producer<Message>>>, board: Arc<Keyboards>) {
    std::thread::Builder::new()
        .name("claviers MIDI".into())
        .spawn(move || {
            let mut open: HashMap<String, MidiInputConnection<()>> = HashMap::new();
            loop {
                if let Ok(scan) = MidiInput::new("Gwerr") {
                    let ports: Vec<_> = scan.ports().into_iter().map(|p| (p.id(), p)).collect();
                    open.retain(|id, _| ports.iter().any(|(i, _)| i == id));
                    for (id, port) in &ports {
                        if open.contains_key(id) {
                            continue;
                        }
                        let Ok(mut input) = MidiInput::new("Gwerr") else { continue };
                        input.ignore(Ignore::All);
                        let (outbox, heard) = (outbox.clone(), board.clone());
                        let listen = move |_: u64, bytes: &[u8], _: &mut ()| {
                            if let Some(m) = midi::parse(bytes) {
                                heard.heard.fetch_add(1, Relaxed);
                                let _ = outbox.lock().unwrap().push(Message::Midi(m));
                            }
                        };
                        // Un clavier déjà pris par un autre logiciel sera réessayé au tour suivant.
                        if let Ok(c) = input.connect(port, "Gwerr", listen, ()) {
                            open.insert(id.clone(), c);
                        }
                    }
                    *board.names.lock().unwrap() = ports.iter().filter(|(id, _)| open.contains_key(id)).filter_map(|(_, p)| scan.port_name(p).ok()).collect();
                }
                std::thread::sleep(Duration::from_millis(1_500));
            }
        })
        .expect("le fil MIDI doit démarrer");
}
