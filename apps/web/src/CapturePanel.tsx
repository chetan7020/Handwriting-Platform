import { useEffect, useRef, useState, type FormEvent } from "react";
import { json, request, saveFile, type Profile } from "./api";

const terminal = (profile: Profile) =>
  !["queued", "running"].includes(profile.state);
const states: Record<Profile["state"], string> = {
  queued: "Waiting for the capture worker…",
  running: "Extracting samples and building the font…",
  ready: "Ready to use",
  needs_correction: "Correct the missing question mark before using this font.",
  failed: "The capture could not be processed. Try uploading it again.",
};

async function pollProfile(
  token: string,
  id: string,
  signal: AbortSignal,
  update: (profile: Profile) => void,
) {
  for (let attempt = 0; attempt < 240; attempt++) {
    if (signal.aborted) return;
    const profile = await json<Profile>(token, `/profiles/${id}`, { signal });
    if (signal.aborted) return;
    update(profile);
    if (terminal(profile)) return;
    await new Promise((resolve) => window.setTimeout(resolve, 450));
  }
  throw new Error(
    "The capture is still processing. Refresh profiles to check again.",
  );
}

type Props = {
  token: string;
  profiles: Profile[];
  onProfile: (profile: Profile) => void;
  onUse: (profile: Profile) => void;
};

export function CapturePanel({ token, profiles, onProfile, onUse }: Props) {
  const [name, setName] = useState("");
  const [file, setFile] = useState<File>();
  const [replacement, setReplacement] = useState<File>();
  const [characters, setCharacters] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  const active = useRef<AbortController | null>(null);
  const selected = profiles.find((profile) => profile.id === selectedId);
  const missing =
    selected?.report?.cells.filter((cell) => cell.confidence !== "clear") ?? [];

  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      active.current?.abort();
    };
  }, []);

  const pending = selected !== undefined && !terminal(selected);
  useEffect(() => {
    if (working || !selectedId || !pending) return;
    const controller = new AbortController();
    void pollProfile(token, selectedId, controller.signal, onProfile).catch(
      (reason) => {
        if (!controller.signal.aborted) setError((reason as Error).message);
      },
    );
    return () => controller.abort();
  }, [token, selectedId, pending, working, onProfile]);

  async function submit(event: FormEvent, correction: boolean) {
    event.preventDefault();
    if (working || (correction && !selected)) return;
    const image = correction ? replacement : file;
    if (
      !image ||
      image.size > 20 * 1024 * 1024 ||
      !["image/png", "image/jpeg"].includes(image.type)
    ) {
      setError("Choose a PNG or JPEG under 20 MiB.");
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    setWorking(true);
    setError("");
    try {
      const route = correction
        ? `/profiles/${selected!.id}/revisions`
        : "/profiles";
      const headers: Record<string, string> = { "content-type": image.type };
      if (correction) headers["x-capture-characters"] = characters;
      else headers["x-profile-name"] = encodeURIComponent(name.trim());
      const profile = await json<Profile>(token, route, {
        method: "POST",
        headers,
        body: image,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      onProfile(profile);
      setSelectedId(profile.id);
      if (!terminal(profile))
        await pollProfile(token, profile.id, controller.signal, onProfile);
      if (controller.signal.aborted) return;
      if (correction) {
        setCharacters("");
        setReplacement(undefined);
      } else {
        setFile(undefined);
      }
    } catch (reason) {
      if (!controller.signal.aborted) setError((reason as Error).message);
    } finally {
      if (!controller.signal.aborted) setWorking(false);
    }
  }

  async function template() {
    try {
      const response = await request(token, "/capture-template");
      const file = await response.blob();
      if (mounted.current) saveFile(file, "capture-template.pdf");
    } catch (reason) {
      setError((reason as Error).message);
    }
  }

  async function refresh() {
    try {
      const items = await json<Profile[]>(token, "/profiles");
      if (mounted.current) items.slice().reverse().forEach(onProfile);
    } catch (reason) {
      setError((reason as Error).message);
    }
  }

  return (
    <section className="panel capture-panel" aria-labelledby="capture-title">
      <div className="panel-heading">
        <div>
          <h2 id="capture-title">Handwriting profiles</h2>
          <p>
            Print the sheet, write in dark ink, and photograph all four markers.
          </p>
        </div>
        <button className="quiet" onClick={() => void template()}>
          Download A4 template
        </button>
      </div>
      <div className="capture-grid">
        <form
          onSubmit={(event) => void submit(event, false)}
          className="capture-form"
        >
          <h3>New capture</h3>
          <label className="field">
            Profile name
            <input
              required
              maxLength={80}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label className="field">
            Capture image
            <input
              type="file"
              accept="image/png,image/jpeg"
              onChange={(event) => setFile(event.currentTarget.files?.[0])}
            />
          </label>
          <button
            className="primary"
            disabled={!file || !name.trim() || working}
          >
            Build font
          </button>
        </form>
        <div className="capture-review">
          <div className="review-heading">
            <h3>Review capture</h3>
            <button
              className="text-button"
              type="button"
              onClick={() => void refresh()}
              disabled={working}
            >
              Refresh profiles
            </button>
          </div>
          <label className="field">
            Profile version
            <select
              value={selectedId}
              onChange={(event) => setSelectedId(event.target.value)}
              disabled={working}
            >
              <option value="">Choose a profile</option>
              {profiles.map((profile, index) => (
                <option key={profile.id} value={profile.id}>
                  {profile.name} ·{" "}
                  {profile.previousId ? "corrected" : "original"} ·{" "}
                  {profiles.length - index}
                </option>
              ))}
            </select>
          </label>
          {selected && (
            <div className="capture-report">
              <p role="status">
                {selected.error === "recapture_required"
                  ? "The photo could not be read or aligned. Use a PNG or JPEG with all four markers visible and the sheet lying flat."
                  : states[selected.state]}
              </p>
              {selected.report && (
                <div className="coverage">
                  <p data-testid="capture-coverage">
                    <strong>
                      {selected.report.coverage} of {selected.report.total}
                    </strong>{" "}
                    clear samples
                  </p>
                  {missing.length > 0 && (
                    <details>
                      <summary>{missing.length} samples need review</summary>
                      <ul>
                        {missing.map((cell) => (
                          <li key={cell.character}>
                            <strong>{cell.character}</strong> ·{" "}
                            {cell.warnings
                              .map((value) => value.replaceAll("-", " "))
                              .join(", ")}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                  {selected.report.corrections.map((item) => (
                    <p key={item.character}>
                      {item.applied ? "Updated" : "Kept previous sample for"}{" "}
                      {item.character}
                    </p>
                  ))}
                </div>
              )}
              {selected.state === "ready" && (
                <button
                  className="quiet"
                  type="button"
                  onClick={() => onUse(selected)}
                >
                  Use this profile
                </button>
              )}
              {selected.report && (
                <form
                  className="correction"
                  onSubmit={(event) => void submit(event, true)}
                >
                  <label className="field">
                    Characters to correct
                    <input
                      maxLength={76}
                      value={characters}
                      onChange={(event) => setCharacters(event.target.value)}
                    />
                  </label>
                  <label className="field">
                    Replacement capture
                    <input
                      type="file"
                      accept="image/png,image/jpeg"
                      onChange={(event) =>
                        setReplacement(event.currentTarget.files?.[0])
                      }
                    />
                  </label>
                  <button
                    className="quiet"
                    disabled={!characters || !replacement || working}
                  >
                    Save correction
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </section>
  );
}
