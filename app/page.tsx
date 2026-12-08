"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  BRIEFS,
  CUSTOM_BRIEF_MAX,
  CUSTOM_SKILL_MAX_PER_RUN,
  MODEL_LABELS,
  MORE_SKILLS,
  POPULARITY_SOURCE,
  SKILLS,
  TOP_SKILLS,
  approxTokens,
  compact,
  type CustomSkillMeta,
  type SkillMeta,
} from "@/lib/catalog";
import type { RunRecord, RunSummary } from "@/lib/store";
import { PROMPT_VERSION } from "@/lib/version";

type Request = { briefId: string; brief: string; skills: string[]; model: string };
type Card = {
  id: string;
  req: Request;
  status: "loading" | "done" | "error";
  run?: RunRecord;
  partial?: string;
  error?: string;
  cached?: boolean;
  /** Shown while loading, in place of the default text. */
  note?: string;
};

const SKILL_BY_ID = new Map(SKILLS.map((s) => [s.id, s]));
const ORDER = new Map(SKILLS.map((s, i) => [s.id, i]));
// Same order as the server: bundled skills in manifest order, then added skills by id.
const rank = (id: string) => ORDER.get(id) ?? Number.MAX_SAFE_INTEGER;
const sortSkills = (ids: string[]) => [...ids].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
const isCustom = (id: string) => id.startsWith("custom-");

/** Names of skills added by link, for chips. */
const CustomNames = createContext<Map<string, string>>(new Map());

const VIEW_W = 1280;
const VIEW_H = 900;

// Browser storage is a convenience only: everything works without it.
const ls = {
  get<T>(k: string, d: T): T {
    try {
      const v = localStorage.getItem(k);
      return v ? (JSON.parse(v) as T) : d;
    } catch {
      return d;
    }
  },
  set(k: string, v: unknown) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch {}
  },
};

// Saved boards are per prompt version, so a prompt change clears everyone's board.
const BOARD_KEY = `dsp:board:v${PROMPT_VERSION}`;

const uid = () => Math.random().toString(36).slice(2, 10);

export default function Page() {
  const [briefId, setBriefId] = useState(BRIEFS[0].id);
  const [customBrief, setCustomBrief] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [models, setModels] = useState<string[]>(["claude-opus-5-5"]);
  const [model, setModel] = useState("claude-opus-5-5");
  const [limits, setLimits] = useState<{ perIp: number; global: number } | null>(null);
  const [userKey, setUserKey] = useState("");
  const [ownerToken, setOwnerToken] = useState("");
  const [cards, setCards] = useState<Card[]>([]);
  const [tab, setTab] = useState<"board" | "library">("board");
  const [cols, setCols] = useState<1 | 2 | 3>(2);
  // The left panel can be hidden to give the designs more room.
  const [sideOpen, setSideOpen] = useState(true);
  const [library, setLibrary] = useState<RunSummary[]>([]);
  const [peek, setPeek] = useState<"cached" | "new" | null>(null);
  // The left panel shows briefs or skills, one at a time.
  const [sideTab, setSideTab] = useState<"brief" | "skills">("brief");
  // The board slot to highlight briefly (a card id, or the baseline) after "Show result (cached)".
  const [flash, setFlash] = useState<string | null>(null);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [full, setFull] = useState<Card | null>(null);
  // Cards (by id) whose skill notes are switched on; the full-size view shares it.
  const [notesOn, setNotesOn] = useState<Set<string>>(() => new Set());
  const toggleNotes = useCallback(
    (id: string) =>
      setNotesOn((s) => {
        const n = new Set(s);
        if (n.has(id)) n.delete(id);
        else n.add(id);
        return n;
      }),
    [],
  );
  const [customSkills, setCustomSkills] = useState<CustomSkillMeta[]>([]);
  const [showMore, setShowMore] = useState(false);
  const [skillUrl, setSkillUrl] = useState("");
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [showBaseline, setShowBaseline] = useState(true);
  const [baseline, setBaseline] = useState<Card | null>(null);
  const [baselineTry, setBaselineTry] = useState(0);
  // Where the baseline sits among the board's cards; dragging can move it.
  const [baselineAt, setBaselineAt] = useState(0);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const hydrated = useRef(false);
  const customNames = useMemo(() => new Map(customSkills.map((c) => [c.id, c.name])), [customSkills]);

  const brief = briefId === "custom" ? customBrief.trim() : BRIEFS.find((b) => b.id === briefId)!.text;
  const req: Request = useMemo(
    () => ({ briefId, brief, skills: sortSkills(selected), model }),
    [briefId, brief, selected, model],
  );
  const promptTokens = approxTokens(
    selected.reduce((n, id) => n + (SKILL_BY_ID.get(id)?.chars ?? customSkills.find((c) => c.id === id)?.chars ?? 0), 0),
  );

  // Load config, saved settings and the saved board.
  useEffect(() => {
    fetch("/api/runs?config=1")
      .then((r) => r.json())
      .then((c) => {
        setModels(c.models);
        setLimits(c.limits);
        const saved = ls.get<string>("dsp:model", "");
        setModel(c.models.includes(saved) ? saved : c.models[0]);
      })
      .catch(() => {});
    setUserKey(ls.get("dsp:userKey", ""));
    setOwnerToken(ls.get("dsp:ownerToken", ""));
    setCols(ls.get("dsp:cols", 2));
    setSideOpen(ls.get("dsp:sideOpen", true));
    setCustomSkills(ls.get<CustomSkillMeta[]>("dsp:customSkills", []));
    const keys = ls.get<string[]>(BOARD_KEY, []);
    Promise.all(
      keys.map((k) =>
        fetch(`/api/runs?key=${k}`)
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => d?.run as RunRecord | undefined)
          .catch(() => undefined),
      ),
    ).then((runs) => {
      const restored = runs
        .filter((r): r is RunRecord => !!r)
        .map<Card>((run) => ({
          id: uid(),
          req: { briefId: run.briefId, brief: run.brief, skills: run.skills, model: run.model },
          status: "done",
          run,
        }));
      setCards((c) => [...c, ...restored]);
      hydrated.current = true;
    });
  }, []);

  // Save the board (finished results only) and preferences.
  useEffect(() => {
    if (!hydrated.current) return;
    ls.set(BOARD_KEY, cards.filter((c) => c.run).map((c) => c.run!.key));
  }, [cards]);
  useEffect(() => ls.set("dsp:model", model), [model]);
  useEffect(() => ls.set("dsp:cols", cols), [cols]);
  useEffect(() => {
    if (hydrated.current) ls.set("dsp:sideOpen", sideOpen);
  }, [sideOpen]);
  // "Show baseline" always starts checked on each visit, so it isn't remembered.

  // The shared no-skills baseline for preset briefs: made once on the site's
  // key, then served to everyone for free.
  useEffect(() => {
    if (briefId === "custom" || !showBaseline) return setBaseline(null);
    const preset = BRIEFS.find((b) => b.id === briefId)!;
    const r: Request = { briefId, brief: preset.text, skills: [], model };
    const id = `baseline-${briefId}-${model}`;
    setBaseline({ id, req: r, status: "loading", note: "Loading the baseline…" });
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const started = Date.now();
    const poll = () =>
      fetch(`/api/baseline?brief=${briefId}&model=${encodeURIComponent(model)}`)
        .then((res) => res.json())
        .then((d) => {
          if (stop) return;
          if (d.run) setBaseline({ id, req: r, status: "done", run: d.run, cached: true });
          else if (d.status === "generating" && Date.now() - started < 6 * 60_000) {
            setBaseline({ id, req: r, status: "loading", note: "Making the shared baseline. This happens once per brief and takes about a minute." });
            timer = setTimeout(poll, 5000);
          }
          else setBaseline({ id, req: r, status: "error", error: d.error ?? "The baseline isn't ready yet. Try again in a minute." });
        })
        .catch(() => !stop && setBaseline({ id, req: r, status: "error", error: "Couldn't load the baseline." }));
    poll();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [briefId, model, showBaseline, baselineTry]);
  useEffect(() => {
    if (hydrated.current) ls.set("dsp:customSkills", customSkills);
  }, [customSkills]);

  // Names for added skills on restored cards that this browser doesn't know yet.
  useEffect(() => {
    const unknown = [...new Set(cards.flatMap((c) => c.req.skills))].filter((id) => isCustom(id) && !customNames.has(id));
    for (const id of unknown) {
      fetch(`/api/skills?id=${id}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => d?.skill && setCustomSkills((cs) => (cs.some((c) => c.id === id) ? cs : [...cs, d.skill])))
        .catch(() => {});
    }
  }, [cards, customNames]);

  // Is the current selection already cached? (Cached results are free.)
  useEffect(() => {
    setPeek(null);
    if (!req.brief) return;
    const t = setTimeout(() => {
      fetch("/api/generate", { method: "POST", body: JSON.stringify({ ...req, customBrief: req.brief, peek: true }) })
        .then((r) => r.json())
        .then((d) => setPeek(d.cached ? "cached" : "new"))
        .catch(() => {});
    }, 250);
    return () => clearTimeout(t);
  }, [req]);

  const loadLibrary = useCallback(() => {
    if (briefId === "custom") return setLibrary([]);
    fetch(`/api/runs?brief=${briefId}`)
      .then((r) => r.json())
      .then((d) => setLibrary(d.runs ?? []))
      .catch(() => {});
  }, [briefId]);
  useEffect(() => {
    if (tab === "library") loadLibrary();
  }, [tab, loadLibrary]);

  const update = (id: string, patch: Partial<Card>) =>
    setCards((cs) => cs.map((c) => (c.id === id ? { ...c, ...patch } : c)));

  const generate = useCallback(
    async (r: Request) => {
      if (!r.brief) return;
      setNotice(null);
      setTab("board");
      const existing = cards.find(
        (c) => c.run && c.req.brief === r.brief && c.req.model === r.model && c.req.skills.join() === r.skills.join(),
      );
      if (existing) {
        setFlash(existing.id);
        return;
      }
      // No skills on a preset brief is the shared baseline, which may already be showing.
      if (!r.skills.length && baseline?.run && baseline.req.brief === r.brief && baseline.req.model === r.model) {
        setFlash(BASELINE_SLOT);
        return;
      }
      // One column shows a single result; switch to two so it sits beside the others.
      setCols((n) => (n === 1 ? 2 : n));
      const id = uid();
      setCards((cs) => [{ id, req: r, status: "loading" }, ...cs]);

      const headers: Record<string, string> = { "content-type": "application/json" };
      if (userKey) headers["x-user-api-key"] = userKey;
      if (ownerToken) headers["x-owner-token"] = ownerToken;

      try {
        const res = await fetch("/api/generate", {
          method: "POST",
          headers,
          body: JSON.stringify({ briefId: r.briefId, customBrief: r.brief, skills: r.skills, model: r.model }),
        });
        if ((res.headers.get("content-type") ?? "").includes("application/json")) {
          const d = await res.json();
          if (d.run) {
            update(id, { status: "done", run: d.run, cached: true });
            setFlash(id);
          } else update(id, { status: "error", error: d.error ?? "Something went wrong." });
          return;
        }
        // Stream of newline-delimited JSON events.
        const reader = res.body!.getReader();
        const dec = new TextDecoder();
        let buf = "";
        let text = "";
        let lastPaint = 0;
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let nl: number;
          while ((nl = buf.indexOf("\n")) >= 0) {
            const line = buf.slice(0, nl);
            buf = buf.slice(nl + 1);
            if (!line) continue;
            const ev = JSON.parse(line);
            if (ev.type === "start" && typeof ev.remaining === "number") setRemaining(ev.remaining);
            else if (ev.type === "delta") {
              text += ev.text;
              const now = Date.now();
              // Repaint the preview every few seconds; each repaint crossfades in (see FadeFrame).
              if (now - lastPaint > 2500) {
                lastPaint = now;
                update(id, { partial: text });
              }
            } else if (ev.type === "done") update(id, { status: "done", run: ev.run, partial: undefined });
            else if (ev.type === "error") update(id, { status: "error", error: ev.message });
          }
        }
      } catch {
        update(id, { status: "error", error: "Lost the connection. Try again." });
      }
    },
    [cards, baseline, userKey, ownerToken],
  );

  const addFromLibrary = async (s: RunSummary) => {
    // Stays on Browse existing so several results can be added in a row.
    if (cards.some((c) => c.run?.key === s.key)) return;
    const d = await fetch(`/api/runs?key=${s.key}`).then((r) => r.json());
    if (!d.run) return;
    setCards((cs) =>
      cs.some((c) => c.run?.key === s.key)
        ? cs
        : [{ id: uid(), req: { briefId: s.briefId, brief: s.brief, skills: s.skills, model: s.model }, status: "done", run: d.run }, ...cs],
    );
  };

  const toggle = (id: string) => {
    setNotice(null);
    if (isCustom(id) && !selected.includes(id) && selected.filter(isCustom).length >= CUSTOM_SKILL_MAX_PER_RUN) {
      setNotice(`Use at most ${CUSTOM_SKILL_MAX_PER_RUN} added skills at a time.`);
      return;
    }
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  };

  const addSkill = async () => {
    if (!skillUrl.trim() || adding) return;
    setAdding(true);
    setAddError(null);
    try {
      const d = await fetch("/api/skills", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: skillUrl.trim() }),
      }).then((r) => r.json());
      if (!d.skill) {
        setAddError(d.error ?? "Couldn't add that skill.");
        return;
      }
      const skill = d.skill as CustomSkillMeta;
      setCustomSkills((cs) => [skill, ...cs.filter((c) => c.id !== skill.id)]);
      setSkillUrl("");
      if (!selected.includes(skill.id) && selected.filter(isCustom).length < CUSTOM_SKILL_MAX_PER_RUN) {
        setSelected((s) => [...s, skill.id]);
      }
    } catch {
      setAddError("Couldn't reach the server. Try again.");
    } finally {
      setAdding(false);
    }
  };

  const removeSkill = (id: string) => {
    setCustomSkills((cs) => cs.filter((c) => c.id !== id));
    setSelected((s) => s.filter((x) => x !== id));
  };

  // Hide the shared baseline when the same result is already on the board.
  const baselineCard =
    baseline && !cards.some((c) => c.req.skills.length === 0 && c.req.brief === baseline.req.brief && c.req.model === baseline.req.model)
      ? baseline
      : null;

  // The board shows only the selected brief's results; the others wait until you switch back.
  // Preset briefs also match on wording, so cards made from an older version of a brief drop off the board.
  const onBrief = (c: Card) =>
    briefId === "custom" ? c.req.briefId === "custom" : c.req.briefId === briefId && c.req.brief === BRIEFS.find((b) => b.id === briefId)?.text;
  const briefCards = cards.filter(onBrief);
  const otherBriefCards = cards.length - briefCards.length;

  // The board in display order: the baseline slotted in among the cards.
  const BASELINE_SLOT = "baseline";
  const boardItems: { slot: string; card: Card }[] = briefCards.map((c) => ({ slot: c.id, card: c }));
  if (baselineCard) boardItems.splice(Math.min(baselineAt, boardItems.length), 0, { slot: BASELINE_SLOT, card: baselineCard });

  /** Drag-to-reorder: moves the dragged card to where it was dropped. */
  const moveCard = (from: string, to: string) => {
    if (from === to) return;
    const order = boardItems.map((i) => i.slot);
    const a = order.indexOf(from);
    const b = order.indexOf(to);
    if (a < 0 || b < 0) return;
    order.splice(b, 0, ...order.splice(a, 1));
    const at = order.indexOf(BASELINE_SLOT);
    if (at >= 0) setBaselineAt(at);
    const byId = new Map(cards.map((c) => [c.id, c]));
    setCards([...order.filter((id) => byId.has(id)).map((id) => byId.get(id)!), ...cards.filter((c) => !onBrief(c))]);
  };
  // Bring the highlighted card into view if it isn't already, then let the outline fade.
  useEffect(() => {
    if (!flash) return;
    const raf = requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(`[data-slot="${CSS.escape(flash)}"]`);
      if (!el) return;
      const r = el.getBoundingClientRect();
      const fullyVisible = r.top >= 0 && r.bottom <= window.innerHeight;
      if (!fullyVisible) el.scrollIntoView({ behavior: "smooth", block: r.height > window.innerHeight ? "start" : "center" });
    });
    const t = setTimeout(() => setFlash(null), 3000);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(t);
    };
  }, [flash]);

  const dragProps = (slot: string) => ({
    draggable: true,
    dragging: dragId === slot,
    over: overId === slot && dragId !== slot,
    onDragStart: (e: React.DragEvent) => {
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", slot);
      setDragId(slot);
    },
    onDragOver: (e: React.DragEvent) => {
      if (!dragId) return;
      e.preventDefault();
      if (overId !== slot) setOverId(slot);
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      if (dragId) moveCard(dragId, slot);
      setDragId(null);
      setOverId(null);
    },
    onDragEnd: () => {
      setDragId(null);
      setOverId(null);
    },
  });

  const moreSelected = MORE_SKILLS.filter((s) => selected.includes(s.id)).length;

  const freeLine =
    userKey || ownerToken
      ? userKey
        ? "Using your own API key."
        : "Owner token set: no limits."
      : limits
        ? `${remaining ?? limits.perIp} of ${limits.perIp} free generations left today. Cached results are always free.`
        : "";

  return (
    <CustomNames.Provider value={customNames}>
    <div className={`app${sideOpen ? "" : " side-closed"}`}>
      <aside className={`side${sideOpen ? "" : " rail"}`} id="controls">
        <div className="brand">
          <div className="brand-row">
            <h1>Design Skills Playground</h1>
            <button
              className="iconbtn"
              aria-controls="controls"
              aria-expanded={sideOpen}
              aria-label={sideOpen ? "Collapse the panel" : "Expand the panel"}
              title={sideOpen ? "Collapse the panel" : "Expand the panel"}
              onClick={() => setSideOpen((o) => !o)}
            >
              <PanelIcon open={sideOpen} />
            </button>
          </div>
          <p>What are the different design skills actually changing in your designs? Pick a brief, select different design skills, and compare the output.</p>
        </div>

        <div className="tabs side-tabs" role="tablist" aria-label="Brief and skills">
          <button role="tab" id="tab-brief" aria-selected={sideTab === "brief"} aria-controls="panel-brief" onClick={() => setSideTab("brief")}>
            Brief
          </button>
          <button role="tab" id="tab-skills" aria-selected={sideTab === "skills"} aria-controls="panel-skills" onClick={() => setSideTab("skills")}>
            Skills{selected.length ? ` (${selected.length})` : ""}
          </button>
        </div>

        {sideTab === "brief" && (
        <section className="section" role="tabpanel" id="panel-brief" aria-labelledby="tab-brief">
          <div className="options" role="radiogroup" aria-label="Brief">
            {[...BRIEFS, { id: "custom", title: "Write your own", text: "Your own brief, up to 600 characters." }].map((b) => (
              <button
                key={b.id}
                className="opt"
                role="radio"
                aria-checked={briefId === b.id}
                onClick={() => setBriefId(b.id)}
              >
                <div>
                  <div className="t">{b.title}</div>
                  <div className="d">{b.text}</div>
                </div>
              </button>
            ))}
          </div>
          {briefId === "custom" && (
            <textarea
              style={{ marginTop: 6 }}
              placeholder="A pricing page for a note-taking app with three tiers…"
              maxLength={CUSTOM_BRIEF_MAX}
              value={customBrief}
              onChange={(e) => setCustomBrief(e.target.value)}
            />
          )}
        </section>
        )}

        {sideTab === "skills" && (
        <section className="section" role="tabpanel" id="panel-skills" aria-labelledby="tab-skills">
          <h2>
            {selected.length ? `${selected.length} selected` : "None selected"}
            <span style={{ display: "flex", gap: 10 }}>
              <button className="linkbtn" onClick={() => setSelected(TOP_SKILLS.map((s) => s.id))}>Top 10</button>
              <button className="linkbtn" onClick={() => setSelected([])}>None</button>
            </span>
          </h2>
          <p className="hint has-info" style={{ margin: "0 0 8px" }}>
            Top ten installed design skills
            <span className="info">
              <button type="button" className="info-btn" aria-label="Where install counts come from" aria-describedby="popularity-source">
                i
              </button>
              <span role="tooltip" id="popularity-source" className="info-tip">
                {POPULARITY_SOURCE}
              </span>
            </span>
          </p>
          <div className="options">
            {TOP_SKILLS.map((s) => (
              <SkillRow key={s.id} skill={s} on={selected.includes(s.id)} onToggle={() => toggle(s.id)} />
            ))}
          </div>

          <button className="morebtn" aria-expanded={showMore} onClick={() => setShowMore((v) => !v)}>
            {showMore ? "Hide" : "Show"} {MORE_SKILLS.length} more skills
            {moreSelected > 0 ? ` (${moreSelected} on)` : ""}
          </button>
          {showMore && (
            <div className="options">
              {MORE_SKILLS.map((s) => (
                <SkillRow key={s.id} skill={s} on={selected.includes(s.id)} onToggle={() => toggle(s.id)} />
              ))}
            </div>
          )}

          <div className="addskill">
            <div className="addhead">Add your own skill</div>
            <p className="hint" style={{ margin: "0 0 6px" }}>
              Paste a GitHub link to any SKILL.md. Runs with added skills are cached but not listed in Browse existing.
            </p>
            <form
              className="addrow"
              onSubmit={(e) => {
                e.preventDefault();
                addSkill();
              }}
            >
              <input
                type="text"
                inputMode="url"
                placeholder="github.com/owner/repo/blob/main/SKILL.md"
                value={skillUrl}
                onChange={(e) => {
                  setSkillUrl(e.target.value);
                  setAddError(null);
                }}
              />
              <button className="btn" type="submit" disabled={!skillUrl.trim() || adding}>
                {adding ? "Adding…" : "Add"}
              </button>
            </form>
            {addError && <span className="hint warn">{addError}</span>}
            {customSkills.length > 0 && (
              <div className="options" style={{ marginTop: 8 }}>
                {customSkills.map((c) => (
                  <SkillCard
                    key={c.id}
                    name={c.name}
                    tag="Added by you"
                    on={selected.includes(c.id)}
                    onToggle={() => toggle(c.id)}
                    details={
                      <div className="facts">
                        <SourceLink href={c.url} label={repoOwner(c.url)} />
                        <button
                          className="linkbtn"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeSkill(c.id);
                          }}
                        >
                          Remove
                        </button>
                      </div>
                    }
                  />
                ))}
              </div>
            )}
          </div>
        </section>
        )}

        <section className="section">
          <h2>Model</h2>
          {models.length <= 4 ? (
            // A switch rather than a native select: macOS draws its select menu over the box, which looked broken here.
            <div className="tabs model-switch" role="radiogroup" aria-label="Model">
              {models.map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={model === m}
                  title={MODEL_LABELS[m] ?? m}
                  onClick={() => setModel(m)}
                >
                  {(MODEL_LABELS[m] ?? m).replace(/^Claude /, "")}
                </button>
              ))}
            </div>
          ) : (
            <select value={model} onChange={(e) => setModel(e.target.value)}>
              {models.map((m) => (
                <option key={m} value={m}>
                  {MODEL_LABELS[m] ?? m}
                </option>
              ))}
            </select>
          )}
        </section>

        <details>
          <summary>Settings</summary>
          <div className="fields">
            <label className="f">
              Your Anthropic API key (optional, for unlimited runs on your own bill)
              <input
                type="password"
                autoComplete="off"
                placeholder="sk-ant-…"
                value={userKey}
                onChange={(e) => {
                  setUserKey(e.target.value.trim());
                  ls.set("dsp:userKey", e.target.value.trim());
                }}
              />
            </label>
            <span className="hint">
              Kept in this browser only. It goes through this site&apos;s server to Anthropic for each request and is never stored there.
            </span>
            <label className="f">
              Owner token (site owner only)
              <input
                type="password"
                autoComplete="off"
                value={ownerToken}
                onChange={(e) => {
                  setOwnerToken(e.target.value.trim());
                  ls.set("dsp:ownerToken", e.target.value.trim());
                }}
              />
            </label>
          </div>
        </details>

        <div className="go">
          <button className="btn primary" disabled={!req.brief} onClick={() => generate(req)}>
            {peek === "cached" ? "Show result (cached)" : "Generate"}
          </button>
          <span className={`hint ${peek === "cached" ? "ok" : ""}`}>
            {peek === "cached"
              ? "Someone already made this combination, so it's free."
              : `Sends ~${(promptTokens / 1000).toFixed(1)}k tokens of skills. ${freeLine}`}
          </span>
          {notice && <span className="hint warn">{notice}</span>}
        </div>

        <div className="foot">
          Skills are bundled from their original repos under MIT or Apache-2.0, with credit to their authors.
          Results are visual mock-ups, not production code.{" "}
          <a href="https://github.com/casey-kawahara/design-skills-playground" target="_blank" rel="noopener noreferrer">
            Open source on GitHub ↗
          </a>
        </div>
      </aside>

      <main className="main">
        <div className="bar">
          <div className="tabs" role="tablist">
            <button role="tab" aria-selected={tab === "board"} onClick={() => setTab("board")}>
              Board ({briefCards.length + (baselineCard ? 1 : 0)})
            </button>
            <button role="tab" aria-selected={tab === "library"} onClick={() => setTab("library")}>
              Browse existing
            </button>
          </div>
          <div className="spacer" />
          {tab === "board" && (
            <>
              {briefId === "custom" ? (
                <button
                  className="btn small"
                  disabled={!req.brief}
                  onClick={() => generate({ ...req, skills: [] })}
                  title="Same brief and model with no skills, for comparison"
                >
                  + No-skills baseline
                </button>
              ) : (
                <label className="check" title="The same brief with no skills, made once and shared for free">
                  <input type="checkbox" checked={showBaseline} onChange={(e) => setShowBaseline(e.target.checked)} />
                  Show baseline
                </label>
              )}
              <div className="tabs cols" aria-label="Columns">
                {[1, 2, 3].map((n) => (
                  <button key={n} aria-selected={cols === n} onClick={() => setCols(n as 1 | 2 | 3)}>
                    {n} col
                  </button>
                ))}
              </div>
              {briefCards.length > 0 && (
                <button className="btn small" onClick={() => setCards((cs) => cs.filter((c) => !onBrief(c)))}>
                  Clear
                </button>
              )}
            </>
          )}
        </div>

        {tab === "board" ? (
          briefCards.length === 0 && !baselineCard ? (
            <div className="empty">
              <h3>{otherBriefCards > 0 ? "Nothing on the board for this brief yet" : "Nothing on the board yet"}</h3>
              <p>
                Choose a brief and some skills, then press Generate. Turn on the baseline to see what the skills
                actually change. Or open <b>Browse existing</b> to compare results other people already made, for free.
              </p>
            </div>
          ) : (
            <div className={`board c${cols}${dragId ? " dragging" : ""}`}>
              {boardItems.map(({ slot, card: c }) =>
                slot === BASELINE_SLOT ? (
                  <ResultCard
                    key={slot}
                    card={c}
                    drag={dragProps(slot)}
                    slot={slot}
                    flash={flash === slot}
                    onRemove={() => setShowBaseline(false)}
                    onRetry={() => setBaselineTry((n) => n + 1)}
                    onOpen={() => setFull(c)}
                    notes={notesOn.has(c.id)}
                    onToggleNotes={() => toggleNotes(c.id)}
                  />
                ) : (
                  <ResultCard
                    key={slot}
                    card={c}
                    drag={dragProps(slot)}
                    slot={slot}
                    flash={flash === slot}
                    onRemove={() => setCards((cs) => cs.filter((x) => x.id !== c.id))}
                    onRetry={() => {
                      setCards((cs) => cs.filter((x) => x.id !== c.id));
                      generate(c.req);
                    }}
                    onOpen={() => setFull(c)}
                    notes={notesOn.has(c.id)}
                    onToggleNotes={() => toggleNotes(c.id)}
                  />
                ),
              )}
            </div>
          )
        ) : (
          <div className="lib">
            {briefId === "custom" ? (
              <div className="empty">Custom briefs aren&apos;t shared. Pick one of the preset briefs to browse.</div>
            ) : library.length === 0 ? (
              <div className="empty">No results for this brief yet. Be the first.</div>
            ) : (
              library.map((r) => (
                <div className="row" key={r.key}>
                  <SkillChips skills={r.skills} />
                  <span className="hint">{MODEL_LABELS[r.model] ?? r.model}</span>
                  {cards.some((c) => c.run?.key === r.key) ? (
                    <button
                      className="btn small"
                      aria-pressed="true"
                      title="Remove from board"
                      onClick={() => setCards((cs) => cs.filter((c) => c.run?.key !== r.key))}
                    >
                      ✓ On board
                    </button>
                  ) : (
                    <button className="btn small" aria-pressed="false" onClick={() => addFromLibrary(r)}>
                      Add to board
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </main>

      {full?.run && (
        <div className="full" onClick={() => setFull(null)}>
          <div className="top" onClick={(e) => e.stopPropagation()}>
            <SkillChips skills={full.req.skills} />
            <div className="spacer" />
            {hasNotes(full) && (
              <button
                className={`btn small notes-btn${notesOn.has(full.id) ? " on" : ""}`}
                aria-pressed={notesOn.has(full.id)}
                onClick={() => toggleNotes(full.id)}
              >
                <NotesIcon /> Skill notes
              </button>
            )}
            <button className="btn small" onClick={() => setFull(null)}>
              ✕ Close
            </button>
          </div>
          {notesOn.has(full.id) && (
            <div className="full-summary" onClick={(e) => e.stopPropagation()}>
              <SkillSummary html={full.run.html} skills={full.req.skills} />
            </div>
          )}
          <FullFrame html={full.run.html} skills={full.req.skills} notes={notesOn.has(full.id)} />
        </div>
      )}
    </div>
    </CustomNames.Provider>
  );
}

function SkillRow({ skill: s, on, onToggle }: { skill: SkillMeta; on: boolean; onToggle: () => void }) {
  return (
    <SkillCard
      name={s.name}
      tag={s.bestFor}
      aside={s.installs != null ? `${compact(s.installs)} installs` : undefined}
      on={on}
      onToggle={onToggle}
      details={
        <>
          <p className="desc">{s.blurb}</p>
          <div className="facts">
            <SourceLink href={s.sourceUrl} label={s.author} />
          </div>
        </>
      }
    />
  );
}

/**
 * A selectable skill. The whole card is the toggle, so the text sits flush left
 * with no checkbox column.
 */
function SkillCard({
  name,
  tag,
  aside,
  details,
  on,
  onToggle,
}: {
  name: string;
  tag: string;
  aside?: string;
  details: ReactNode;
  on: boolean;
  onToggle: () => void;
}) {
  return (
    <div
      className={`skill${on ? " on" : ""}`}
      role="checkbox"
      aria-checked={on}
      tabIndex={0}
      onClick={onToggle}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          onToggle();
        }
      }}
    >
      <div className="skill-top">
        <span className="t">{name}</span>
        {on && (
          <span className="tick" aria-hidden="true">
            ✓
          </span>
        )}
      </div>
      <div className="skill-sub">
        <span className="tag">{tag}</span>
        {aside && <span className="tag stat">{aside}</span>}
      </div>
      <div className="skill-more">{details}</div>
    </div>
  );
}

/** The author's name, linking to the skill's source in a new tab. */
function SourceLink({ href, label }: { href: string; label: string }) {
  return (
    <a
      className="source"
      href={href}
      target="_blank"
      rel="noreferrer"
      title="View the skill's source on GitHub"
      onClick={(e) => e.stopPropagation()}
    >
      {label}
      <span aria-hidden="true"> ↗</span>
    </a>
  );
}

/** Owner from a raw.githubusercontent.com or gist URL, for added skills. */
function repoOwner(url: string): string {
  try {
    return new URL(url).pathname.split("/").filter(Boolean)[0] || "Source";
  } catch {
    return "Source";
  }
}

function SkillChips({ skills }: { skills: string[] }) {
  const customNames = useContext(CustomNames);
  if (skills.length === 0) return <div className="chips"><span className="chip base">No skills (baseline)</span></div>;
  return (
    <div className="chips">
      {skills.map((id) => (
        <span className="chip" key={id}>
          {SKILL_BY_ID.get(id)?.name ?? customNames.get(id) ?? (isCustom(id) ? "Added skill" : id)}
        </span>
      ))}
    </div>
  );
}

/** True when a finished skill run has elements Claude tagged with data-skill. */
function hasNotes(card: Card) {
  return !!card.run && card.req.skills.length > 0 && (/\sdata-skill=/.test(card.run.html) || /name="skill-summary"/.test(card.run.html));
}

/** Claude's one-line page-wide summary per skill, from <meta name="skill-summary"> tags, in the card's skill order. */
function skillSummaries(html: string, skills: string[]): { id: string; text: string }[] {
  if (typeof DOMParser === "undefined") return [];
  const end = html.search(/<\/head>/i);
  const head = end >= 0 ? html.slice(0, end + 7) : html.slice(0, 20000);
  const doc = new DOMParser().parseFromString(head, "text/html");
  const found = new Map<string, string>();
  doc.querySelectorAll('meta[name="skill-summary"]').forEach((m) => {
    const id = m.getAttribute("data-skill") ?? "";
    const text = (m.getAttribute("content") ?? "").trim();
    if (id && text && !found.has(id)) found.set(id, text);
  });
  return skills.filter((id) => found.has(id)).map((id) => ({ id, text: found.get(id)! }));
}

/** The "overall changes" lines shown above the design while skill notes are on. */
function SkillSummary({ html, skills }: { html: string; skills: string[] }) {
  const info = useNotesInfo(skills);
  const rows = useMemo(() => skillSummaries(html, skills), [html, skills]);
  if (!rows.length) return null;
  return (
    <ul className="skill-summary" aria-label="Overall changes by skill">
      {rows.map((r) => (
        <li key={r.id}>
          <span className="sw" style={{ background: info.colors[r.id] }} aria-hidden="true" />
          <b>{info.names[r.id]}:</b> {r.text}
        </li>
      ))}
    </ul>
  );
}

const NOTE_COLORS = ["#e5484d", "#0090ff", "#30a46c", "#f76b15", "#8e4ec6", "#d6409f", "#12a594", "#ad7f58"];

/** What the preview needs to label tagged elements: each skill's name and color. */
function useNotesInfo(skills: string[]) {
  const customNames = useContext(CustomNames);
  return useMemo(() => {
    const names: Record<string, string> = {};
    const colors: Record<string, string> = {};
    skills.forEach((id, i) => {
      names[id] = SKILL_BY_ID.get(id)?.name ?? customNames.get(id) ?? (isCustom(id) ? "Added skill" : id);
      colors[id] = NOTE_COLORS[i % NOTE_COLORS.length];
    });
    return { names, colors };
  }, [skills, customNames]);
}

/**
 * Skill notes: Claude tags elements a skill shaped with data-skill and
 * data-skill-note. When the parent switches notes on, this script outlines
 * each tagged element in its skill's color with the skill name on a label;
 * hovering an element adds Claude's note. A tag that wraps other tags is
 * skipped, and very large tagged areas get a dashed outline with no fill, so
 * the detailed tags stand out. Labels are sized up by 1/scale so
 * they stay readable in a scaled-down card.
 */
const NOTES_SCRIPT = `<script>(function(){var st=null,layer=null;function clear(){if(layer){layer.remove();layer=null;}}function draw(){clear();if(!st||!st.on)return;var els=document.querySelectorAll("[data-skill]");if(!els.length)return;layer=document.createElement("div");layer.style.cssText="position:absolute;left:0;top:0;width:0;height:0;z-index:2147483647;pointer-events:none;";var k=1/(st.scale||1),px=function(n){return Math.round(n*k)+"px"},sx=window.scrollX,sy=window.scrollY;els.forEach(function(el){if(el.querySelector("[data-skill]"))return;var r=el.getBoundingClientRect();if(r.width<2||r.height<2)return;var big=r.width*r.height>360000;var id=el.getAttribute("data-skill")||"",c=st.colors[id]||"#e5484d",name=st.names[id]||id,note=el.getAttribute("data-skill-note")||"";var b=document.createElement("div");b.style.cssText="position:absolute;box-sizing:border-box;pointer-events:auto;border:"+px(2)+(big?" dashed ":" solid ")+c+";border-radius:"+px(4)+";background:"+(big?"transparent":c+"14")+";left:"+(r.left+sx)+"px;top:"+(r.top+sy)+"px;width:"+r.width+"px;height:"+r.height+"px;";var t=document.createElement("div");t.style.cssText="position:absolute;left:-"+px(2)+";top:0;"+(r.top+sy>16*k?"transform:translateY(-100%);":"")+"max-width:"+px(360)+";padding:"+px(3)+" "+px(8)+";border-radius:"+px(4)+";background:"+c+";color:#fff;font:600 "+px(12)+"/1.35 system-ui,sans-serif;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";t.textContent=name;b.onmouseenter=function(){t.textContent=name+(note?": "+note:"");t.style.whiteSpace="normal";b.style.zIndex="1";};b.onmouseleave=function(){t.textContent=name;t.style.whiteSpace="nowrap";b.style.zIndex="";};b.appendChild(t);layer.appendChild(b);});document.documentElement.appendChild(layer);}addEventListener("message",function(e){var d=e.data;if(e.source!==parent||!d||d.type!=="dsp-notes")return;st=d;draw();});addEventListener("resize",function(){if(st&&st.on)draw();});addEventListener("load",function(){if(st&&st.on)setTimeout(draw,300);});})();</script>`;

/** Sends the notes state to a preview iframe (on load and whenever it changes). */
function postNotes(frame: HTMLIFrameElement | null, msg: { on: boolean; scale: number; names: Record<string, string>; colors: Record<string, string> }) {
  frame?.contentWindow?.postMessage({ type: "dsp-notes", ...msg }, "*");
}

function NotesIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 2l1.9 5.6L19.5 9.5l-5.6 1.9L12 17l-1.9-5.6L4.5 9.5l5.6-1.9z" />
      <path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z" />
    </svg>
  );
}

/** The design at its native 1280px width, scaled to fill the modal so it never sits pinned left. */
/**
 * Generated pages often have links like href="/" or "adopt.html". In a srcdoc
 * iframe those resolve against this site, so a click would load the whole
 * playground inside the card (where its API calls then fail). This script,
 * added to every preview, keeps clicks and form submits inside the mock-up.
 */
const NAV_GUARD = `<script>(function(){document.addEventListener("click",function(e){var a=e.target&&e.target.closest&&e.target.closest("a[href]");if(!a)return;var h=a.getAttribute("href")||"";if(h.charAt(0)==="#"&&h.length>1)return;e.preventDefault();},true);document.addEventListener("submit",function(e){e.preventDefault();},true);})();</script>`;
function guardNav(html: string) {
  const inject = NAV_GUARD + NOTES_SCRIPT;
  const head = html.match(/<head[^>]*>/i);
  if (head) return html.replace(head[0], head[0] + inject);
  const doctype = html.match(/^\s*<!doctype[^>]*>/i);
  return doctype ? doctype[0] + inject + html.slice(doctype[0].length) : inject + html;
}

function FullFrame({ html, skills, notes }: { html: string; skills: string[]; notes: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const info = useNotesInfo(skills);
  const [box, setBox] = useState({ w: VIEW_W, h: VIEW_H });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setBox({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const scale = box.w / VIEW_W;
  const msg = { on: notes, scale, ...info };
  useEffect(() => postNotes(frame.current, msg), [notes, scale, info]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="fullframe" ref={ref} onClick={(e) => e.stopPropagation()}>
      <iframe
        ref={frame}
        onLoad={() => postNotes(frame.current, msg)}
        sandbox="allow-scripts"
        srcDoc={guardNav(html)}
        title="Full size result"
        style={{ width: VIEW_W, height: box.h / scale, transform: `scale(${scale})` }}
      />
    </div>
  );
}

/**
 * The preview iframe, double-buffered: each new version of the page loads in a
 * hidden layer and fades in over the old one, so streaming updates don't flash.
 */
function FadeFrame({ html, scale, skills, notes }: { html: string; scale: number; skills: string[]; notes: boolean }) {
  const frames = useRef(new Map<number, HTMLIFrameElement>());
  const info = useNotesInfo(skills);
  const msg = { on: notes, scale, ...info };
  useEffect(() => frames.current.forEach((f) => postNotes(f, msg)), [notes, scale, info]); // eslint-disable-line react-hooks/exhaustive-deps
  const [layers, setLayers] = useState<{ id: number; html: string; shown: boolean }[]>(() => [{ id: 0, html, shown: true }]);
  const next = useRef(1);
  useEffect(() => {
    setLayers((ls) => (ls[ls.length - 1]?.html === html ? ls : [...ls.slice(-1), { id: next.current++, html, shown: false }]));
  }, [html]);
  const reveal = (id: number) => {
    setLayers((ls) => ls.map((l) => (l.id === id ? { ...l, shown: true } : l)));
    // Drop the older layer once the fade has finished.
    setTimeout(() => setLayers((ls) => (ls.length > 1 && ls[ls.length - 1].id === id ? ls.slice(-1) : ls)), 450);
  };
  return (
    <>
      {layers.map((l) => (
        <iframe
          key={l.id}
          ref={(f) => {
            if (f) frames.current.set(l.id, f);
            else frames.current.delete(l.id);
          }}
          sandbox="allow-scripts"
          srcDoc={guardNav(l.html)}
          title="Result"
          className={l.shown ? "shown" : undefined}
          onLoad={() => {
            postNotes(frames.current.get(l.id) ?? null, msg);
            if (!l.shown) reveal(l.id);
          }}
          style={{ width: VIEW_W, height: VIEW_H, transform: `scale(${scale})` }}
        />
      ))}
    </>
  );
}

/** A sidebar icon with a chevron: points left to collapse, right to expand. */
function PanelIcon({ open }: { open: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M9 3v18" />
      <path d={open ? "M16 15l-3-3 3-3" : "M14 9l3 3-3 3"} />
    </svg>
  );
}

type DragProps = {
  draggable: boolean;
  dragging: boolean;
  over: boolean;
  onDragStart: (e: React.DragEvent) => void;
  onDragOver: (e: React.DragEvent) => void;
  onDrop: (e: React.DragEvent) => void;
  onDragEnd: () => void;
};

function ResultCard({
  card,
  onRemove,
  onRetry,
  onOpen,
  drag,
  slot,
  flash,
  notes = false,
  onToggleNotes,
}: {
  card: Card;
  onRemove: () => void;
  onRetry: () => void;
  onOpen: () => void;
  drag?: DragProps;
  slot?: string;
  flash?: boolean;
  notes?: boolean;
  onToggleNotes?: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.5);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setScale(e.contentRect.width / VIEW_W));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const html = card.run?.html ?? card.partial;

  return (
    <article
      data-slot={slot}
      className={`card${drag?.dragging ? " is-dragging" : ""}${drag?.over ? " is-over" : ""}${flash ? " flash" : ""}`}
      draggable={drag?.draggable}
      onDragStart={drag?.onDragStart}
      onDragOver={drag?.onDragOver}
      onDrop={drag?.onDrop}
      onDragEnd={drag?.onDragEnd}
    >
      <header title={drag ? "Drag to move this result" : undefined}>
        {drag && (
          <span className="grip" aria-hidden="true">
            ⠿
          </span>
        )}
        <div className="who">
          <SkillChips skills={card.req.skills} />
          <div className="sub">
            {MODEL_LABELS[card.req.model] ?? card.req.model}
          </div>
        </div>
        <div className="actions">
          {hasNotes(card) && onToggleNotes && (
            <button
              className={`btn small sq notes-btn${notes ? " on" : ""}`}
              onClick={onToggleNotes}
              aria-pressed={notes}
              aria-label="Skill notes"
              title={notes ? "Hide skill notes" : "Show what the skills changed"}
            >
              <NotesIcon />
            </button>
          )}
          {card.run && (
            <button className="btn small sq" onClick={onOpen} aria-label="Full size" title="Full size">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
              </svg>
            </button>
          )}
          <button className="btn small sq" onClick={onRemove} aria-label="Remove" title="Remove">
            ✕
          </button>
        </div>
      </header>
      {notes && card.run && <SkillSummary html={card.run.html} skills={card.req.skills} />}
      <div className="frame" ref={ref} style={{ height: VIEW_H * scale }}>
        {html && <FadeFrame html={html} scale={scale} skills={card.req.skills} notes={notes && !!card.run} />}
        {card.status === "loading" &&
          (html ? (
            <div className="designing-pill">
              <span className="dot" aria-hidden="true" />
              {card.note ?? "Still designing…"}
            </div>
          ) : (
            <div className="overlay loading">
              <span className="soft-pulse">{card.note ?? "Designing… this takes 20 to 60 seconds."}</span>
            </div>
          ))}
        {card.status === "error" && (
          <div className="overlay err">
            <div>
              <p>{card.error}</p>
              <button className="btn small" onClick={onRetry}>
                Try again
              </button>
            </div>
          </div>
        )}
      </div>
    </article>
  );
}
