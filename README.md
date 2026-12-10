# QLink 0.9.9.5 — Electron / Windows

Questa release utilizza il renderer HTML verificato della 0.9.9.1, senza riscriverlo. In Electron applica un piccolo patch separato per GO da tastiera, scelta dei Trigger Marker e regolazione con rotella. Restano inoltre le correzioni mirate alla finestra Visual Output su Electron 45 e rimozione dei pulsanti Preflight/Diagnostics sovrapposti all'interfaccia. Cue, transizioni, waveform, automation, Group, MIDI e motore Visual non vengono riscritti.

## Installazione e utilizzo (nessuna programmazione manuale)

1. Creare un **repository GitHub** (privato se il sorgente non deve essere pubblico).
2. Caricare i **contenuti** di questa cartella alla radice del repository, mantenendo anche `.github/workflows/windows-installer.yml`.
3. Aprire GitHub → **Actions** → **Build QLink Windows** → **Run workflow**. Il workflow parte anche a ogni push su `main`.
4. A compilazione riuscita, aprire l'esecuzione in Actions → **Artifacts** → scaricare `QLink-Windows-0.9.9.5-x64`.
5. Dentro lo ZIP dell'artifact ci saranno:
   - `QLink-Setup-0.9.9.5-x64.exe` — installer NSIS di Windows 64 bit;
   - `QLink-Portable-0.9.9.5-x64.exe` — app portable;
   - `SHA256SUMS.txt` — checksum per verificare i download.
6. Per pubblicare automaticamente una Release scaricabile dal repository, creare e inviare il tag `v0.9.9.5`. Occorre permettere a GitHub Actions di scrivere le Releases (impostazione repository, se necessaria).

**Nota:** questo ambiente non ha accesso al registry npm né a un runner Windows, quindi l'eseguibile Electron/NSIS non è stato compilato qui. GitHub Actions lo compilerà sul runner Windows. Non confondere il precedente launcher Edge/Go con questa build.

## Test / uso da riga di comando (opzionale)

Richiede Node.js 22+ (24 consigliato):

```sh
npm install
npm run check
npm start
npm run dist:win
```

Le dipendenze sono fissate a versioni specifiche. Non è presente un `package-lock.json`, perché non sarebbe corretto inventarne uno offline. Su GitHub la prima esecuzione usa `npm install`. Dopo una prima installazione online, committare il lockfile generato per usare automaticamente `npm ci` in seguito.

## Perché `qlink://app/index.html`

La finestra è Electron, **non Edge**. Lo schema `qlink://` è interno, sicuro e *standard* per Chromium: dà un'origine stabile a IndexedDB e localStorage, necessari alla cache dei media e alle impostazioni persistenti. Non apre alcun server HTTP e non richiede connettività in fase di spettacolo. L'origine è diversa dalla vecchia versione HTML aperta in browser, quindi non importa automaticamente la vecchia cache: usare il salvataggio dello show e la funzione **Browse Project Folder…** per ricollegare i media o trasferire uno Show Bundle.

La finestra Visual Output usa ancora il sistema `window.open('', 'stagecueOutput')` e `document.write()` del motore originale, autorizzato soltanto per quella finestra. Le altre finestre esterne sono bloccate.

## Compatibilità delle funzioni

- Audio, Visual, Group, Automation, Fade, trigger, MIDI, OSC e waveform: **HTML di base invariato**. `desktop/renderer-patch.cjs` corregge interazioni specifiche della versione Windows 0.9.9.5.
- Input di media e ricollegamento: rimangono quelli dell'HTML. L'accesso a cartelle e file va collaudato su Windows con i media reali.
- Output video: finestra Electron secondaria, senza riscrivere il motore video; richiede test con un vero secondo monitor/proiettore.
- File dello show: invariato. Il caricamento automatico dei media nella cache Electron non è una nuova funzione della v0.9.9.5.
- Codec: rimangono quelli supportati dalla distribuzione Electron/Chromium. Non è incluso un decoder FFmpeg esterno.
- MIDI: vengono richiesti i permessi Chromium necessari; OSC WebSocket usa ancora il bridge esterno già previsto nell'HTML.
- Installer attualmente **non firmato**. Windows SmartScreen potrebbe avvisare; per la distribuzione professionale sarà opportuna una firma del codice.

## Architettura per futuri engine nativi

`desktop/native/engines.cjs` dichiara le capacità dell'app e, in questa versione, disattiva esplicitamente gli engine nativi. `desktop/preload.cjs` espone un unico bridge isolato `window.qlinkDesktop.getEngineCapabilities()` senza toccare il motore esistente. A una versione futura corrisponderanno driver audio/video nativi caricati dal processo principale o da processi separati, accompagnati da una *facade* esplicita per cue, sync e media. Non è ancora implementata nessuna di queste sostituzioni.

## Test Windows prima dell'utilizzo in teatro

1. Avvio e riavvio: preferenze e cache persistenti.
2. Apertura di uno show precedente, Browse Project Folder, relink Missing e refresh waveform.
3. GO, STOP ALL e transizioni Audio / Visual / Group / Automation.
4. Due Video consecutivi con dissolvenza, Output su monitor secondario, fullscreen, maschere, keystone e warp.
5. Trigger marker e periferiche MIDI USB (input e output); OSC Bridge locale.
6. Sospensione/riattivazione display, rimozione monitor e ripresa dopo crash.

Non utilizzare una build non collaudata in uno spettacolo dal vivo.

## Stato funzionale 0.9.9.5

La selezione dei marker ora segue la cue effettivamente visualizzata nella waveform. La rotella regola slider e spinbox, il pan del dock e i trigger marker; ulteriori handle grafici richiedono verifiche dedicate. L'audio incorporato nelle Visual cue con Video Output chiuso resta da correggere (#3). Verificare su Windows prima dell'uso in uno show.

## Icone unificate — 0.9.9.5

La build utilizza **una sola sorgente Navi completa** in `build/navi.png`: le quattro ali e tutti e tre i punti restano visibili, senza ritaglio dal logotipo. Lo script `scripts/generate-icons.cjs` ricrea `build/qlink.ico` a ogni controllo/build (16, 24, 32, 48, 64, 128 e 256 px) senza dipendenze esterne. Il vecchio ICO errato non è più versionato.

Sono collegati allo stesso asset: icona EXE e finestra, NSIS installer, uninstaller e header, collegamenti del menu Start/Desktop, favicon Electron (richiesta `qlink://app/favicon.png?v=0.9.9.5`, non in cache) e la favicon HTML originale, che già incorpora questa medesima immagine. Nessuna modifica al motore cue/media.

Su Windows, se un collegamento **già aggiunto alla barra delle applicazioni** continua a visualizzare l'icona precedente, rimuoverlo e riaggiungerlo dopo l'installazione; Windows può mantenere una cache delle vecchie icone. Per testare una nuova versione usare i nuovi EXE della build 0.9.9.5, non l'artifact 0.9.9.2.

## Automation e Show — 0.9.9.5

- Le cue **Automation/Transition** non mostrano più Play e Stop nella colonna Play della Cue List. GO, autofollow, MIDI e le normali transizioni restano operativi.
- Nel relativo Inspector, quando il parametro include **Audio Gain**, è selezionabile la curva **Linear, Ease In, Ease Out, S-Curve o Equal Power**, in coerenza con i fade della waveform. La scelta usa il già esistente campo serializzato `fadeInCurve` della cue: gli show precedenti restano Linear.
- In modalità **Show** i pannelli Show Status e Waveform non hanno più cornici e ombre interne rosse. Il tema Edit resta invariato.

Le correzioni per la riproduzione audio delle Visual senza Video Output (#3) e per la waveform dei file video (#11) sono separate da questa modifica e richiedono ancora prove su media reali.

## Riproduzione Visual senza Output e waveform — 0.9.9.5

- Le **Visual cue video con audio** creano un player audio indipendente nel renderer principale. L'output del proiettore resta silenziato (niente doppia riproduzione); aprire/chiudere la finestra non cambia il routing sonoro. Il player usa la catena Web Audio già esistente (Gain, Pan, mute, mix bus, automation ed EQ). Playback, Pause/Resume, Stop, Stop All e seek si allineano alla cue.
- La **waveform stereo dei file video** viene estratta dalla vera traccia audio con FFmpeg incluso nella distribuzione Windows, anziché tentare di decodificare il contenitore MP4/MOV/WebM come un AudioBuffer. I picchi sono mantenuti in memoria per cue; video senza audio mostrano la dicitura dedicata **NO AUDIO TRACK**. Un file video importato in precedenza viene rielaborato alla prima selezione/riproduzione della cue.
- Il decoder utilizza un canale IPC isolato, senza permettere di scegliere comandi né percorsi locali; analizza fino a 220 MiB di sorgente per richiesta. File più grandi non ottengono una waveform da questo decoder e devono essere ottimizzati o ridotti per l'analisi. Non altera i file dello show.
- Include le modifiche di 0.9.9.4: Automation senza Play/Stop nella Cue List; scelta curve Audio Gain; bordi rossi Show Status/waveform rimossi. Icone Navi originali mantenute dalla 0.9.9.3.

**Test:** sono presenti test automatici sulla struttura ICO, sulle curve, sulla logica del player indipendente, sui PCM stereo e su veri video MP4 con e senza audio. La compatibilità finale con monitor/proiettore fisico, formati multimediali differenti e dispositivi MIDI richiede comunque prova su Windows.


## QLink 0.9.9.6 — Visual stability and fade curve diagrams

- **Visual audio with background or minimized output (#3):** the audio timeline stays independent from the projector; Video Output is no longer allowed to rewind the soundtrack when the window is covered, minimized or throttled. Projector video can catch up when it regains focus, while explicit transport seeks, trim and loop remain supported.
- **Video audio waveform (#11):** FFmpeg extraction feeds precomputed L/R peaks to both existing waveform render paths, caches results by media source and works without opening Video Output. The decoded waveform is retried after temporary errors; a useful diagnostic is displayed for failures and silent videos are labeled "NO AUDIO TRACK". The selected Visual is also initialized when the Electron patch first loads.
- **Fade curve diagrams (#17):** miniature shapes of Linear, Ease In, Ease Out, S-Curve and Equal Power in the waveform fade handles and selection modal, plus selectable previews in the Audio, Visual and Audio Gain Automation Inspector. The shape and fade direction correspond to the real curve algorithm.
- **Windows distribution:** builds run only after successful tests on the main branch and publish installer, portable executable and SHA256 checksums in GitHub **Releases**. GitHub Actions artifact storage is full, so Releases bypasses that artifact quota and avoids duplicate PR packaging.

Automated tests cover MP4/AAC and silent MP4 extraction, background playback synchronization, Pause/Resume, stereo peak caching, error reporting/retry and curve sample shapes. **Physical testing on Windows with a real Video Output and the user's media remains required; CI cannot establish that all display-driver and codec interactions are resolved.**


## QLink 0.9.9.8 — waveform Visual, Stop All e granularità

Release correttiva, **non** versione stabile 1.0.

- **Waveform delle Visual (#11):** il video viene trasferito al processo Electron in blocchi da massimo 4 MiB e analizzato con FFmpeg senza il precedente limite per-file di 220 MiB (nuovo limite esplicito: 2 GiB di sorgente). Viene disegnata anche una forma d'onda stereo direttamente dal risultato PCM, indipendentemente dal ramo di painting legacy. La timeline mostra progresso, esito ed eventuali errori di analisi con pulsante **Riprova waveform**.
- **Stop All delle Visual (#21):** il player audio indipendente rimane attivo durante una dissolvenza di 0,5 s e viene chiuso soltanto alla fine; il video può essere rimosso immediatamente senza tagliare l'audio. Previsti fallback e teardown dei nodi.
- **Granularità (#20):** Speed in Inspector e Dock a passi di 1 punto percentuale (anziché 5); gli altri input percentuali con passo 5 diventano passo 1, con movimento della rotella più fine per pan e trigger marker.
- **Test:** regressioni su chunk IPC ordinati e limitati, decoder FFmpeg per MP4 con AAC, fade dello Stop All, precisione dei controlli, più test reale Electron che misura pixel della waveform sulla canvas della Visual selezionata.

Lo storico degli show esistenti non è modificato. La v1.0 è riservata alla prima release stabilizzata dopo collaudo pratico. L'issue della firma digitale SmartScreen (#19) richiede ancora una identità verificata e un certificato/servizio di firma: resta aperta.

## QLink 0.9.9.8 — performance candidate

The Windows installer is gated on unit, native decoder and real Electron performance tests. Visual source recovery is lazy, media are stored as Blobs, waveform peaks persist per media, and analysis is serialized and cancellable. The audio/video playback engine is retained. Physical Windows testing with the user's show is still required; no release is marked stable until that passes.
