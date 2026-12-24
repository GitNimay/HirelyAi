"use client";

import Editor from "@monaco-editor/react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ENVS, LANGUAGES, type Language, type PublicProblem, type RunResult } from "@/lib/ai-interview/workspace";
import type { RoomSocket } from "./candidate";
import { ask, Select } from "../kit";
import { primary } from "../step-frame";
import { Icon, icons } from "../ui";

// Follows the site theme (data-theme on <html>, else the OS). Local so this chunk doesn't pull Excalidraw.
const dark = () => {
  const t = document.documentElement.dataset.theme;
  return t ? t === "dark" : !matchMedia("(prefers-color-scheme: light)").matches;
};
const onTheme = (cb: () => void) => {
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => mo.disconnect();
};
const useDark = () => useSyncExternalStore(onTheme, dark, () => true);

const TONE: Record<string, string> = { easy: "text-success", medium: "text-foreground", hard: "text-danger" };

/**
 * Coding round: problem statement on the left, a VS Code-like editor (Monaco) with a language picker on the right,
 * Run (visible tests) and the results under it. Code goes to the room debounced; the room keeps the latest version.
 */
export function CodeWorkspace({
  socket,
  problem,
  starter,
  initial,
  run,
}: {
  socket: RoomSocket;
  problem: PublicProblem;
  starter: Partial<Record<Language, string>>;
  initial: { language: Language; code: string } | null;
  run: { running: boolean; result: RunResult | null };
}) {
  const isDark = useDark();
  // Code problems offer all six languages; an environment problem has exactly one (its own file)
  const langs = (Object.keys(LANGUAGES) as Language[]).filter((l) => l in starter);
  const [language, setLanguage] = useState<Language>(
    initial && initial.language in starter ? initial.language : langs[0],
  );
  // Seed is only the first value Monaco mounts with. Later keystrokes stay in the ref.
  const [seed] = useState(() => initial?.code ?? starter[language] ?? "");
  const codeRef = useRef(seed);
  const editorRef = useRef<{ setValue(v: string): void } | null>(null);
  const env = problem.env ? ENVS[problem.env] : null;
  const checks = env?.grade === "checks";
  const timer = useRef(0);

  const push = (language: Language, code: string) => socket.send({ t: "code", problem: problem.id, language, code });
  const unsent = useRef(""); // the language of an edit still waiting for the debounce
  useEffect(() => () => clearTimeout(timer.current), []);
  // A reload or closed tab doesn't wait for the debounce
  useEffect(() => {
    const flush = () => {
      if (unsent.current)
        socket.send({ t: "code", problem: problem.id, language: unsent.current, code: codeRef.current });
    };
    window.addEventListener("beforeunload", flush);
    return () => window.removeEventListener("beforeunload", flush);
  }, [socket, problem.id]);

  function edit(v: string) {
    codeRef.current = v;
    const lang = language;
    clearTimeout(timer.current);
    unsent.current = lang;
    timer.current = window.setTimeout(() => ((unsent.current = ""), push(lang, v)), 1500);
  }

  async function switchTo(next: Language) {
    // A pending edit belongs to the old language: drop it so it can't land after the new starter
    clearTimeout(timer.current);
    const code = codeRef.current;
    // Untouched starter code just swaps; real work asks first
    if (
      code.trim() !== (starter[language] ?? "").trim() &&
      !(await ask({
        title: `Switch to ${LANGUAGES[next].label}?`,
        body: "Your current code will be replaced with the starter code.",
        confirm: "Switch",
      }))
    )
      return;
    const nextCode = starter[next] ?? "";
    codeRef.current = nextCode;
    editorRef.current?.setValue(nextCode);
    setLanguage(next);
    unsent.current = "";
    push(next, nextCode);
  }

  return (
    <div className="grid h-full min-h-0 lg:grid-cols-[minmax(280px,2fr)_3fr]">
      <section className="min-h-0 space-y-4 overflow-y-auto border-b border-border p-4 text-sm leading-relaxed lg:border-r lg:border-b-0">
        <div>
          <h2 className="font-display text-xl font-normal">{problem.title}</h2>
          <p className={`text-xs font-medium capitalize ${TONE[problem.difficulty]}`}>
            {problem.difficulty}
            {env && <span className="font-normal text-muted"> · {env.label}</span>}
          </p>
        </div>
        <p className="whitespace-pre-wrap">{problem.statement}</p>
        {checks ? (
          <div>
            <h3 className="font-medium">Requirements</h3>
            <ul className="mt-1 space-y-1">
              {problem.visible.map((t) => (
                <li key={t.name} className="flex gap-2">
                  <Icon d={icons.check} size={14} className="mt-1 shrink-0 text-muted" />
                  {t.name}
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <>
            {[
              ["Input", env ? problem.input : `Line 1: T, the number of test cases. Then each case. ${problem.input}`],
              ["Output", env ? problem.output : `One line per test case. ${problem.output}`],
              ["Constraints", problem.constraints],
            ].map(([k, v]) => (
              <div key={k}>
                <h3 className="font-medium">{k}</h3>
                <p className="whitespace-pre-wrap">{v}</p>
              </div>
            ))}
            <div className="space-y-2">
              <h3 className="font-medium">Examples</h3>
              {problem.visible.map((t) => (
                <div key={t.name} className="grid grid-cols-2 gap-2 font-mono text-xs">
                  <pre className="overflow-x-auto rounded-md bg-surface p-2 whitespace-pre">
                    {env ? t.input : `1\n${t.input}`}
                  </pre>
                  <pre className="overflow-x-auto rounded-md bg-surface p-2 whitespace-pre">{t.output}</pre>
                </div>
              ))}
            </div>
          </>
        )}
        <p className="text-xs text-muted">
          {checks
            ? "Your interviewer also checks a few things that aren't listed."
            : "There are also hidden tests your interviewer may run."}
        </p>
      </section>

      <section className="flex min-h-0 flex-col">
        <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border px-3">
          {langs.length > 1 ? (
            <Select
              aria-label="Language"
              value={language}
              onChange={(v) => void switchTo(v as Language)}
              className="h-8 rounded-md border border-line-control hover:border-line-control-hover bg-surface px-2 text-sm font-medium shadow-(--elev-control)"
              options={langs.map((value) => ({ value, label: LANGUAGES[value].label }))}
            />
          ) : (
            <p className="min-w-0 truncate text-sm">
              <span className="font-medium">{LANGUAGES[language].label}</span>
              {env && <span className="ml-2 font-mono text-xs text-muted">{env.file}</span>}
            </p>
          )}
          <button
            type="button"
            aria-busy={run.running}
            disabled={run.running}
            className={`${primary} h-8`}
            onClick={() => (clearTimeout(timer.current), push(language, codeRef.current), socket.send({ t: "run" }))}
          >
            <Icon d="play" size={14} />
            {run.running ? (checks ? "Checking…" : "Running…") : checks ? "Check" : "Run"}
          </button>
        </div>
        <div className="min-h-0 flex-1">
          <Editor
            language={LANGUAGES[language].monaco}
            defaultValue={seed}
            onChange={(v) => edit(v ?? "")}
            onMount={(ed) => {
              editorRef.current = ed;
              ed.onDidPaste((e) => {
                const text = ed.getModel()?.getValueInRange(e.range) ?? "";
                socket.send({ t: "paste", chars: text.length, lines: text.split("\n").length, into: "editor" });
              });
            }}
            theme={isDark ? "vs-dark" : "light"}
            options={{
              minimap: { enabled: false },
              fontSize: 14,
              scrollBeyondLastLine: false,
              tabSize: env ? 2 : 4,
              automaticLayout: true,
            }}
          />
        </div>
        <Results run={run} checks={checks} />
      </section>
    </div>
  );
}

function Results({ run, checks }: { run: { running: boolean; result: RunResult | null }; checks: boolean }) {
  const r = run.result;
  return (
    <div className="max-h-56 shrink-0 overflow-y-auto border-t border-border p-3 text-sm" aria-live="polite">
      {run.running ? (
        <p className="text-muted">{checks ? "Checking your file…" : "Running your code…"}</p>
      ) : !r ? (
        <p className="text-muted">
          {checks ? "Check your file against the requirements." : "Run your code to test it against the examples."}
        </p>
      ) : (
        <div className="space-y-2">
          <p className={`font-medium ${r.status === "Accepted" ? "text-success" : "text-danger"}`}>
            {r.status === "unavailable"
              ? "Code execution is unavailable right now"
              : r.status === "Invalid file"
                ? r.status
                : `${r.status} · ${r.passed}/${r.total} passed`}
            {r.time != null && (
              <span className="ml-2 text-xs font-normal text-muted">
                {r.time}s · {Math.round((r.memory ?? 0) / 1024)} MB
              </span>
            )}
          </p>
          {r.error && (
            <pre className="overflow-x-auto rounded-md bg-surface p-2 font-mono text-xs whitespace-pre-wrap text-danger">
              {r.error}
            </pre>
          )}
          <ul className="space-y-1">
            {r.cases.map((c) => (
              <li key={c.name} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-xs">
                <span className={c.passed ? "text-success" : "text-danger"}>
                  <Icon d={c.passed ? icons.check : icons.close} size={12} className="inline" /> {c.name}
                </span>
                {!c.passed && c.expected !== undefined && (
                  <span className="font-mono text-muted">
                    expected <span className="text-foreground">{c.expected}</span> · got{" "}
                    <span className="text-foreground">{c.got || "(nothing)"}</span>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
