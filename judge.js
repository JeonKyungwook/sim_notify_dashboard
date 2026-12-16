/* sim_notify web judge - the same rules as sim_notify.py v3.5 (`check` and `verify`).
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
      summary: /UVM_ERROR\s*:\s*(\d+)/,
      fsummary: /UVM_FATAL\s*:\s*(\d+)/
    },
    xcelium: {
      detect: /^xrun\(|TOOL:\s+xrun|xmsim:|Cadence Design Systems/,
      done: /Simulation complete via|\$finish|TOOL:\s+xrun.*Exiting/im,
      err: /xmsim: \*[EF],|Simulation FAILED|\$finish\(1\)|UVM_(ERROR|FATAL)(?!\s*:\s*\d)/i,
      warn: /xmsim: \*W,(?!RNQUIE)|UVM_WARNING(?!\s*:\s*\d)/i,
      summary: /UVM_ERROR\s*:\s*(\d+)/,
      fsummary: /UVM_FATAL\s*:\s*(\d+)/
    },
    dc: {
      detect: /Design Compiler|DC Ultra|dc_shell/,
      done: /^Thank you\.\.\.|dc_shell\S*> *exit/im,
      err: /^Error:/i,
      warn: /^Warning:/i
    }
  };
  const TAIL_N = 20;   // sim_notify.py TAIL_N (v3.5: message tail only; the done marker is searched in every line)
  const UVM_LINE = /UVM_(ERROR|FATAL)/i;   // matched error lines the UVM summary counts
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
  // v3.5 (midterm feedback): UVM_ERROR+UVM_FATAL summary != matched UVM lines -> surplus is UNCLASSIFIED (NEW), never SUCCESS;
  //                          the done marker is searched in every line, not only the last 20
  function judge(text, opts) {
    opts = opts || {};
    const pname = pickProfile(text, opts.profile || "auto");
    const p = PROFILES[pname];
    const lines = splitLines(text);
    let errs = 0, warns = 0, esum = null, fsum = null, doneLine = null;
    const matched = [];
    lines.forEach(function (l, i) {
      if (p.err.test(l)) { errs++; matched.push({ i: i + 1, l: l }); }
      if (p.warn.test(l)) warns++;
      if (doneLine === null && p.done.test(l)) doneLine = i + 1;
      if (p.summary) { const m = l.match(p.summary); if (m) esum = parseInt(m[1], 10); }
      if (p.fsummary) { const m = l.match(p.fsummary); if (m) fsum = parseInt(m[1], 10); }
    });
    const summary = (esum === null && fsum === null) ? null : (esum || 0) + (fsum || 0);
    const uvmLines = matched.filter(function (m) { return UVM_LINE.test(m.l); }).length;
    const mismatch = summary !== null && summary !== uvmLines;
    const unclassified = mismatch ? Math.max(0, summary - uvmLines) : 0;
    errs += unclassified;
    const done = doneLine !== null;
    const known = opts.known || [];
    const NEW = [], KNOWN = [];
    matched.forEach(function (m) {
      m.known = known.some(function (k) { return k.re.test(m.l); });
      (m.known ? KNOWN : NEW).push(m);
    });
    const nNew = NEW.length + unclassified;
    const verdict = mismatch ? "FAIL" : opts.newOnly ? (nNew === 0 && done ? "SUCCESS" : "FAIL")
                                                     : (errs === 0 && done ? "SUCCESS" : "FAIL");
    return { profile: pname, done: done, doneLine: doneLine, errors: errs, warnings: warns, matched: matched,
             newLines: NEW, knownLines: KNOWN, newCount: nNew, verdict: verdict, tail: lines.slice(-SEND_N),
             summary: summary, uvmLines: uvmLines, mismatch: mismatch, unclassified: unclassified,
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
  const INT = /^\s*[+-]?\d+\s*$/, INT_STRICT = /^-?\d+$/;
  const ELAPSED = /^\d{2,}:[0-5]\d:[0-5]\d$/, TS = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
  const STATUS_OK = ["SUCCESS", "FAIL", "DONE", "INTERRUPTED"], SENT_OK = ["yes", "no", "print", "failed"], SOURCE_OK = ["live", "replay"];
  // runs.csv mode = the same checks as `sim_notify.py verify --runs` (v3.5: value ranges too) ; archive (index.csv) mode = HW5 rules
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
        if (!INT.test(r.errors || "") || !INT.test(r.new_errors || "") || !INT.test(r.known_errors || "")) {
          p.push("line " + line + ": non-integer count"); return;
        }
        const e = parseInt(r.errors, 10), n = parseInt(r.new_errors, 10), k = parseInt(r.known_errors, 10);
        if (n + k !== e) p.push("line " + line + ": new+known (" + n + "+" + k + ") != errors (" + e + ")");
        if (r.status === "SUCCESS" && r.exit_code !== "0") p.push("line " + line + ": SUCCESS with exit=" + r.exit_code);
        if (r.status === "SUCCESS" && n !== 0) p.push("line " + line + ": SUCCESS with NEW errors=" + n);
        return;
      }
      const P = function (msg) { p.push("line " + line + " (" + (r.name || "?") + "): " + msg); };
      const miss = RUNS_FIELDS.filter(function (k) { return !(k in r) || r[k] === ""; });
      if (miss.length) P("empty/missing " + miss.join(","));
      const st = r.status || "";
      if (st && STATUS_OK.indexOf(st) < 0) P("status='" + st + "' not one of " + STATUS_OK.join("/"));
      if (r.profile && Object.keys(PROFILES).concat(["-"]).indexOf(r.profile) < 0) P("profile='" + r.profile + "' unknown");
      if (r.sent && SENT_OK.indexOf(r.sent) < 0) P("sent='" + r.sent + "' not one of " + SENT_OK.join("/"));
      if (r.source && SOURCE_OK.indexOf(r.source) < 0) P("source='" + r.source + "' not one of live/replay");
      if (r.elapsed && !ELAPSED.test(r.elapsed)) P("elapsed='" + r.elapsed + "' not HH:MM:SS");
      if (r.timestamp && !TS.test(r.timestamp)) P("timestamp='" + r.timestamp + "' not YYYY-MM-DD HH:MM:SS");
      if (r.exit_code && !INT_STRICT.test(r.exit_code)) P("exit_code='" + r.exit_code + "' not an integer");
      const cnt = {};
      ["errors", "new_errors", "known_errors", "warnings"].forEach(function (k) {
        const v = r[k] || "";
        if (!v) return;
        if (!INT_STRICT.test(v)) { P(k + "='" + v + "' not an integer"); return; }
        cnt[k] = parseInt(v, 10);
        if (cnt[k] < 0) P(k + "=" + v + " is negative");
      });
      if (!("errors" in cnt && "new_errors" in cnt && "known_errors" in cnt)) return;
      const e = cnt.errors, n = cnt.new_errors, k = cnt.known_errors;
      if (n + k !== e) P("new+known (" + n + "+" + k + ") != errors (" + e + ")");
      if (st === "SUCCESS" && r.exit_code !== "0") P("SUCCESS with exit=" + r.exit_code);
      if (st === "SUCCESS" && n !== 0) P("SUCCESS with NEW errors=" + n);
      if (st === "FAIL" && e === 0 && r.exit_code === "0") P("FAIL but errors=0 and exit=0");
      if (st === "INTERRUPTED" && r.sent !== "no") P("INTERRUPTED but sent=" + r.sent);
    });
    return p;
  }

  const API = { PROFILES: PROFILES, DEFAULT_KNOWN: DEFAULT_KNOWN, TAIL_N: TAIL_N, SEND_N: SEND_N,
                splitLines: splitLines, pickProfile: pickProfile, parseKnown: parseKnown, judge: judge,
                triage: triage, maskPath: maskPath, RUNS_FIELDS: RUNS_FIELDS, parseCSV: parseCSV, verifyRuns: verifyRuns };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  else root.SimJudge = API;
})(typeof window !== "undefined" ? window : this);
