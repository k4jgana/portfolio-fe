import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";

type FilmMetadata = {
  description?: string;
  genres?: string[];
  directors?: string[];
  runtime?: number;
  poster_path?: string;
  rating?: number;
};

type Film = {
  id: number;
  title: string;
  year: number;
  added_date: string | null;
  enrichment_status: string | null;
  metadata_json: FilmMetadata | null;
};

type FilmInput = { title: string; year: string; added_date: string };

export default function FilmManager({ request }: { request: (path: string, init?: RequestInit) => Promise<Response> }) {
  const [films, setFilms] = useState<Film[]>([]);
  const [query, setQuery] = useState("");
  const [genre, setGenre] = useState("");
  const [form, setForm] = useState<FilmInput>({ title: "", year: "", added_date: "" });
  const [editing, setEditing] = useState<number | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    const response = await request("/cd-api/movies");
    if (!response.ok) throw new Error("Could not load films.");
    setFilms(await response.json() as Film[]);
  }

  useEffect(() => {
    let active = true;
    request("/cd-api/movies").then(async (response) => {
      if (!response.ok) throw new Error("Could not load films.");
      const data = await response.json() as Film[];
      if (active) setFilms(data);
    }).catch(() => { if (active) setError("Could not load films."); });
    return () => { active = false; };
  }, [request]);

  const hasPendingFilms = films.some((film) => film.enrichment_status === "pending");
  useEffect(() => {
    if (!hasPendingFilms) return;
    const timer = window.setInterval(() => {
      void request("/cd-api/movies").then((response) => {
        if (!response.ok) throw new Error();
        return response.json();
      }).then((data: Film[]) => setFilms(data)).catch(() => setError("Could not refresh film details."));
    }, 10000);
    return () => window.clearInterval(timer);
  }, [hasPendingFilms, request]);

  const genres = useMemo(() => [...new Set(films.flatMap((film) => film.metadata_json?.genres ?? []))].sort(), [films]);
  const visible = films.filter((film) =>
    (film.title.toLowerCase().includes(query.toLowerCase()) ||
      (film.metadata_json?.directors ?? []).some((director) => director.toLowerCase().includes(query.toLowerCase())))
    && (!genre || film.metadata_json?.genres?.includes(genre)));

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await request(editing === null ? "/cd-api/movies" : `/cd-api/movies/${editing}`, {
        method: editing === null ? "POST" : "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, year: Number(form.year), added_date: form.added_date || null }),
      });
      if (!response.ok) {
        const body = await response.json();
        throw new Error(typeof body.detail === "string" ? body.detail : "Could not save film.");
      }
      setShowForm(false);
      setEditing(null);
      setForm({ title: "", year: "", added_date: "" });
      await load();
      window.setTimeout(() => { void load().catch(() => {}); }, 4000);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save film.");
    } finally { setBusy(false); }
  }

  async function remove(film: Film) {
    if (!window.confirm(`Remove “${film.title}”?`)) return;
    try {
      const response = await request(`/cd-api/movies/${film.id}`, { method: "DELETE" });
      if (!response.ok) throw new Error("Could not remove film.");
      setFilms((current) => current.filter((item) => item.id !== film.id));
    } catch { setError("Could not remove film."); }
  }

  async function retry(film: Film) {
    try {
      const response = await request(`/cd-api/movies/${film.id}/enrich`, { method: "POST" });
      if (!response.ok) throw new Error();
      await load();
      window.setTimeout(() => { void load().catch(() => {}); }, 4000);
    } catch { setError("Could not retry film metadata."); }
  }

  return <main className="cd-main">
    <section className="cd-summary film-summary" aria-label="Film collection summary">
      <div><strong>{films.length}</strong><span>Films</span></div>
      <button type="button" onClick={() => { setEditing(null); setForm({ title: "", year: "", added_date: "" }); setShowForm(!showForm); }}>+ Add film</button>
    </section>
    {showForm && <form className="cd-form cd-add-form film-add-form" onSubmit={(event) => void save(event)}>
      <h2>{editing === null ? "Add a film" : "Edit film"}</h2>
      <label>Title<input required maxLength={300} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></label>
      <label>Release year<input type="number" min="1888" max="2100" required value={form.year} onChange={(event) => setForm({ ...form, year: event.target.value })} /></label>
      <label>Date added<input type="date" value={form.added_date} onChange={(event) => setForm({ ...form, added_date: event.target.value })} /></label>
      <div className="cd-form__actions"><button type="button" onClick={() => setShowForm(false)}>Cancel</button><button type="submit" disabled={busy}>Save</button></div>
    </form>}
    {error && <p className="cd-error" role="alert">{error}</p>}
    <section className="cd-controls film-controls" aria-label="Find films">
      <label className="cd-search"><span className="cd-sr-only">Search films</span><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search title or director…" /></label>
      <label>Genre <select value={genre} onChange={(event) => setGenre(event.target.value)}><option value="">All genres</option>{genres.map((item) => <option key={item}>{item}</option>)}</select></label>
    </section>
    <p className="cd-results">{visible.length} films shown</p>
    <section className="cd-grid film-grid" aria-label="Film collection">
      {visible.map((film) => <article className="cd-card film-card" key={film.id}>
        <div className="film-card__poster">
          {film.metadata_json?.poster_path && <img src={`https://image.tmdb.org/t/p/w185${film.metadata_json.poster_path}`} alt={`${film.title} poster`} loading="lazy" />}
        </div>
        <div className="cd-card__copy"><h2>{film.title} ({film.year})</h2>
          <p>{film.metadata_json?.directors?.join(", ")}</p>
          <p>{film.metadata_json?.genres?.join(" · ")}</p>
          <p>{film.metadata_json?.description}</p>
          {film.enrichment_status !== "complete" && <p>Metadata {film.enrichment_status || "pending"}</p>}
        </div>
        <div className="cd-card__actions">
          <button type="button" onClick={() => { setEditing(film.id); setForm({ title: film.title, year: String(film.year), added_date: film.added_date ?? "" }); setShowForm(true); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Edit</button>
          <button type="button" onClick={() => void retry(film)}>Refresh details</button>
          <button type="button" onClick={() => void remove(film)}>Remove</button>
        </div>
      </article>)}
    </section>
    {visible.length === 0 && <p className="cd-empty">No films match this view.</p>}
    <div className="catalog-attribution"><a href="https://www.themoviedb.org/" target="_blank" rel="noreferrer"><img src="https://www.themoviedb.org/assets/2/v4/logos/v2/blue_short-8e7b30f73a4020692ccca9c88bafe5dcb6f8a62a4c6bc55cd9ba82bb2cd95f6c.svg" alt="TMDB" width="100" /></a><p>This product uses the TMDB API but is not endorsed or certified by TMDB.</p></div>
  </main>;
}
