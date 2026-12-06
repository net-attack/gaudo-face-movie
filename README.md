# Gaudo Face Movie

Der Name spielt mit Picasso → Picasa und Gaudí → Gaudo. Damit erinnert er an die Face Movies aus Picasa.

Lokale Filmvorschau aus Fotos derselben Person. Zum Bauen wird eine Rust-Installation mit Cargo und rustup benötigt.

```sh
rustup target add wasm32-unknown-unknown
cargo build --release --target wasm32-unknown-unknown
python3 -m http.server 8000 --bind 127.0.0.1
```

Im Browser http://localhost:8000 öffnen. Mindestens zwei Fotos auswählen. Die Vorschau verwendet die Reihenfolge der Dateiliste des Browsers. Die App ermittelt Augen, Nase und Mund lokal mit den mitgelieferten face-api.js-Modellen (Version 0.22.2, Lizenz in models/LICENSE). Sie vergleicht Gesichtsmerkmale über die Serie und startet den Film automatisch, sobald mindestens zwei Bilder eindeutig zugeordnet sind. Gleich häufig auftretende Personen können ohne Referenz mehrdeutig bleiben. Unklare Fotos werden ausgelassen. Rust berechnet die Ausrichtung, Canvas zeichnet die Übergänge.

## Personen aus Synology Photos importieren

Nach dem WebAssembly-Build im Projektverzeichnis den lokalen Rust-Dienst starten.

```sh
cargo run --manifest-path server/Cargo.toml
```

http://localhost:8766 öffnen. Standardmäßig sind die zehn neuesten Fotos vorausgewählt. Bei Bedarf die Anzahl ändern und auf „Import from Synology“ klicken. DSM-Adresse mit HTTP oder HTTPS eingeben, anmelden, die Person wählen und „Load photos“ anklicken. Bei einer gültigen Sitzung öffnet sich die Personenauswahl direkt. Bei HTTPS muss der Rechner dem NAS-Zertifikat vertrauen. „Advanced photo selection“ enthält Zeitraum, alternative Auswahlverfahren und den Filmstreifen. Über „Sign out“ die DSM-Sitzung beenden.

Der lokale Dienst vermittelt lesende Photos-Anfragen und die DSM-Anmeldung. HTTP überträgt die Anmeldung unverschlüsselt. Nach erfolgreicher Anmeldung merkt sich der Browser DSM-Adresse und Benutzername. Passwort und Einmalcode werden nur für die Anmeldung verwendet und nach dem Absenden aus dem Formular gelöscht. Die Sitzungskennung liegt im Session Storage des Tabs. Ein Reload stellt die DSM-Verbindung wieder her, sofern die Sitzung noch gültig ist. Abmelden entfernt den Eintrag. Die Photos-Schnittstellen sind inoffiziell dokumentiert und können je nach Paketversion abweichen.

## Schnittstudio und 4K-Export

Die letzten N Fotos bis heute, eine über den Zeitraum verteilte Auswahl oder alle Aufnahmen lassen sich nach Aufnahmedatum eingrenzen. Bei lokalen Dateien dient das Änderungsdatum als Ersatz für ein fehlendes EXIF-Datum. Im Filmstreifen lassen sich Fotos ein- und ausschließen sowie verschieben. Mit „Auswahl vorschlagen“ werden die Einstellungen erneut auf den importierten Bildbestand angewendet. Für einen größeren Bestand die Fotos erneut importieren.

Der optionale MP3-Import verwendet FFmpeg und Python 3 mit NumPy, SciPy und librosa für die Beat-Erkennung. Musikstart und -ende bestimmen die Filmlänge. Übergänge enden auf nahe gelegenen Beats, bei fehlendem Beat regelmäßig. Ohne Musik dauert jede Aufnahme zwei Sekunden. Für den MP4-Export muss FFmpeg mit libx265 (und bei Musik AAC) im Suchpfad stehen. Das Studio exportiert 3840 × 2160 Pixel bei 24 Bildern pro Sekunde.

Synology liefert zunächst Vorschauen. Der Export lädt bei Bedarf für die ausgewählten Fotos eine größere Vorschau oder das Original. Der Renderer hält höchstens zwei dieser Detailbilder und den bisherigen Stapel auf einer gemeinsamen Fläche. Einzelbilder werden als Datenstrom an FFmpeg geschickt. Die temporären Exportdateien enthalten den Film und gegebenenfalls die Tonquelle.
