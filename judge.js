/* sim_notify web judge - the same rules as sim_notify.py v2.6 (`check` and `verify`).
 * Shared by the page (window.SimJudge) and by web/tests/parity.js (node: require).
 * Keep this file in step with PROFILES / summarize / cmd_check / cmd_verify in sim_notify.py
 * and re-run `node web/tests/parity.js` after any change.
 * Nothing here touches the network: logs are judged in memory only. */
(function (root) {
  "use strict";

  // ---- PROFILES: ported 1:1 from sim_notify.py ----
  // detect: Python uses re.search(pattern, head) with NO flags -> no i/m here either.
  // done / err / warn: Python uses re.I | re.M; err/warn are applied line by line.
  // summary: Python uses no flags.
  const PROFILES = {
    vcs: {
      detect: /Chronologic VCS|V C S   S i m u l a t i o n/,
      done: /\$finish|--- UVM Report Summary ---|--- SIM DONE ---/im,
      err: /UVM_(ERROR|FATAL)(?!\s*:\s*\d)|\bError[-:\[]|^Fatal|Segmentation fault/i,
      warn: /UVM_WARNING(?!\s*:\s*\d)|\bWarning[-:\[]/i,
      summary: /UVM_ERROR\s*:\s*(\d+)/
    },
    xcelium: {
      detect: /^xrun\(|TOOL:\s+xrun|xmsim:|Cadence Design Systems/,
      done: /Simulation complete via|\$finish|TOOL:\s+xrun.*Exiting/im,
      err: /xmsim: \*[EF],|Simulation FAILED|\$finish\(1\)|UVM_(ERROR|FATAL)(?!\s*:\s*\d)/i,
      warn: /xmsim: \*W,(?!RNQUIE)|UVM_WARNING(?!\s*:\s*\d)/i,
      summary: /UVM_ERROR\s*:\s*(\d+)/
    },
    dc: {
      detect: /Design Compiler|DC Ultra|dc_shell/,
      done: /^Thank you\.\.\.|dc_shell\S*> *exit/im,
      err: /^Error:/i,
      warn: /^Warning:/i
    }
  };
  const TAIL_N = 20;   // sim_notify.py TAIL_N: the done marker is searched in the last 20 lines
  const SEND_N = 8;    // lines put into a notification

  // Same text as web/samples/known_errors.txt (parity.js checks that they are identical).
  const DEFAULT_KNOWN = [
    "# known_errors.txt - human-approved list (one regex per line, case-insensitive)",
    "PWR-201            # SAIF file not found -> no SAIF generated in this flow yet",
    "UIT-453            # Design has no test model -> DFT not used",
    "dft_signal_defs.*CMD-015   # dft_signal_defs.tcl not present -> DFT not used",
    "CTL model attached",
    "No model found on design",
    ""
  ].join("\n");

  // Python reads text files with universal newlines (\r\n, \r, \n) and iterates lines without the final empty one.
  function splitLines(text) {
    const lines = String(text).split(/\r\n|\r|\n/);
    if (lines.length && lines[lines.length - 1] === "") lines.pop();
    return lines;
  }

  function pickProfile(text, name) {
    if (name && name !== "auto") return name;
    const head = String(text).slice(0, 4000);
    for (const k of Object.keys(PROFILES)) if (PROFILES[k].detect.test(head)) return k;
    return "vcs";
  }

  // known_errors.txt -> [{src, re}] ; bad regexes are reported, not silently dropped
  function parseKnown(text) {
    const pats = [], bad = [];
    String(text || "").split(/\r\n|\r|\n/).forEach(function (l) {
      const p = l.split("#")[0].trim();
      if (!p) return;
      try { pats.push({ src: p, re: new RegExp(p, "i") }); } catch (e) { bad.push(p); }
    });
    return { pats: pats, bad: bad };
  }

  // summarize + classify + verdict, like `sim_notify.py check --log X [--known K] [--new-only]`
  // opts: {profile:"auto"|"vcs"|"xcelium"|"dc", known:[{re}] , newOnly:bool}
  function judge(text, opts) {
    opts = opts || {};
    const pname = pickProfile(text, opts.profile || "auto");
    const p = PROFILES[pname];
    const lines = splitLines(text);
    let errs = 0, warns = 0, sum = null;
    const matched = [];
    lines.forEach(function (l, i) {
      if (p.err.test(l)) { errs++; matched.push({ i: i + 1, l: l }); }
      if (p.warn.test(l)) warns++;
      if (p.summary) { const m = l.match(p.summary); if (m) sum = parseInt(m[1], 10); }
    });
    if (sum !== null) errs = Math.max(errs, sum);
    const tail = lines.slice(-TAIL_N);
    const done = p.done.test(tail.join("\n"));
    const known = opts.known || [];
    const NEW = [], KNOWN = [];
    matched.forEach(function (m) {
      m.known = known.some(function (k) { return k.re.test(m.l); });
      (m.known ? KNOWN : NEW).push(m);
    });
    const verdict = opts.newOnly ? (NEW.length === 0 && done ? "SUCCESS" : "FAIL")
                                 : (errs === 0 && done ? "SUCCESS" : "FAIL");
    return { profile: pname, done: done, errors: errs, warnings: warns, matched: matched,
             newLines: NEW, knownLines: KNOWN, verdict: verdict, tail: lines.slice(-SEND_N),
             lineCount: lines.length, firstErrorLine: matched.length ? matched[0].i : null };
  }

  // rule-based excerpt like `sim_notify.py triage` (first N error lines, +/- context, 1-based numbers)
  // mask: account directory only (decision D10: /home/<user>), tool install paths fully
  function maskPath(t) {
    return t.replace(/\/home\/[^\/\s]+/g, "/home/<masked>").replace(/\/(opt|tools)\/\S+/g, "<masked>");
  }
  function triage(text, res, name, first, ctx, mask) {
    const lines = splitLines(text);
    const hits = res.matched.slice(0, first);
    const out = ["# triage excerpt: " + name + " profile=" + res.profile + " errors=" + res.matched.length +   // same header as CLI v3.1
                 ", showing first " + hits.length + " (context +/-" + ctx + ")"];
    hits.forEach(function (m) {
      out.push("--- error at line " + m.i + " ---");
      for (let i = Math.max(0, m.i - 1 - ctx); i < Math.min(lines.length, m.i + ctx); i++) {
        let t = lines[i].slice(0, 200);
        if (mask) t = maskPath(t);
        out.push(String(i + 1).padStart(6) + (i === m.i - 1 ? ">>" : "  ") + " " + t);
      }
    });
    return out.join("\n");
  }

  // ---- runs.csv ----
  const RUNS_FIELDS = ["timestamp", "name", "profile", "status", "exit_code", "elapsed", "errors",
                       "new_errors", "known_errors", "warnings", "log", "sent"];
  function parseCSV(t) {
    const rows = String(t).trim().split(/\r?\n/).filter(function (r) { return r.trim() !== ""; })
      .map(function (r) { return r.split(","); });
    if (!rows.length) return [];
    const h = rows.shift().map(function (x) { return x.trim(); });
    return rows.map(function (r) {
      const o = {};
      h.forEach(function (k, i) { o[k] = (r[i] === undefined ? "" : r[i]).trim(); });
      // synth_logs/index.csv (log archive) -> same shape as runs.csv
      if ("run_timestamp" in o) {
        o.timestamp = o.run_timestamp; o.profile = o.profile || "dc"; o.log = o.local_file || "";
        o.sent = o.check || ""; o.exit_code = o.exit_code || "-"; o.elapsed = o.elapsed || "-"; o.warnings = o.warnings || "0";
      }
      return o;
    });
  }
  const INT = /^\s*[+-]?\d+\s*$/;
  // runs.csv mode = the same checks as `sim_notify.py verify --runs` ; archive (index.csv) mode = HW5 rules
  function verifyRuns(rows) {
    const p = [];
    const arch = rows.length && ("local_file" in rows[0]);
    rows.forEach(function (r, idx) {
      const line = idx + 2;   // line 2 = first data row, as in sim_notify.py
      if (arch) {
        if (r.check === "MISMATCH") p.push("line " + line + ": archive check MISMATCH (log counts differ from runs.csv)");
        if (r.status === "UNKNOWN" || r.status === "INTERRUPTED") return;
        const miss = RUNS_FIELDS.filter(function (k) { return k !== "log" && (!(k in r) || r[k] === ""); });
        if (miss.length) p.push("line " + line + ": empty/missing " + miss.join(","));
      } else {
        const miss = RUNS_FIELDS.filter(function (k) { return !(k in r) || r[k] === ""; });
        if (miss.length) p.push("line " + line + ": empty/missing " + miss.join(","));
      }
      if (!INT.test(r.errors || "") || !INT.test(r.new_errors || "") || !INT.test(r.known_errors || "")) {
        p.push("line " + line + ": non-integer count"); return;
      }
      const e = parseInt(r.errors, 10), n = parseInt(r.new_errors, 10), k = parseInt(r.known_errors, 10);
      if (n + k !== e) p.push("line " + line + ": new+known (" + n + "+" + k + ") != errors (" + e + ")");
      if (r.status === "SUCCESS" && r.exit_code !== "0") p.push("line " + line + ": SUCCESS with exit=" + r.exit_code);
      if (r.status === "SUCCESS" && n !== 0) p.push("line " + line + ": SUCCESS with NEW errors=" + n);
      if (!arch) {
        if (r.status === "FAIL" && e === 0 && r.exit_code === "0") p.push("line " + line + ": FAIL but errors=0 and exit=0");
        if (r.status === "INTERRUPTED" && r.sent !== "no") p.push("line " + line + ": INTERRUPTED but sent=" + r.sent);
      }
    });
    return p;
  }

  const API = { PROFILES: PROFILES, DEFAULT_KNOWN: DEFAULT_KNOWN, TAIL_N: TAIL_N, SEND_N: SEND_N,
                splitLines: splitLines, pickProfile: pickProfile, parseKnown: parseKnown, judge: judge,
                triage: triage, maskPath: maskPath, RUNS_FIELDS: RUNS_FIELDS, parseCSV: parseCSV, verifyRuns: verifyRuns };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  else root.SimJudge = API;
})(typeof window !== "undefined" ? window : this);
