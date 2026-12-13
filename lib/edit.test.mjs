import assert from "node:assert/strict";
import * as E from "./edit.ts";

const v1 = {
  duration: 10, aspect: "9:16", music: true,
  style: { font: "Inter", size: 6.4, color: "#ffffff", highlight: "#2ef2d6", background: "pill", position: 30, animation: "fade-slide" },
  texts: [{ id: "t0", text: "Hook line here", start: 0, end: 5, highlight: ["Hook"] }, { id: "t1", text: "Second", start: 5, end: 10, highlight: [] }],
  shots: [
    { id: "s0", moment_id: "m0", clip_id: "c0", clip_name: "A", drive_file_id: "d", in_s: 2, out_s: 6, start: 0, end: 4, description: "a", framing: "face", shows_person: true, thumb_path: null, proxy_path: "p0", why: "" },
    { id: "s1", moment_id: "m1", clip_id: "c1", clip_name: "B", drive_file_id: "d", in_s: 0, out_s: 6, start: 4, end: 10, description: "b", framing: "wide", shows_person: false, thumb_path: null, proxy_path: "p1", why: "" },
  ],
};

let tl = E.normalize(v1);
assert.equal(tl.version, 2);
assert.equal(tl.duration, 10);
assert.equal(tl.shots[1].start, 4);
assert.equal(tl.shots[0].speed, 1);
assert.equal(tl.style.weight, 800, "old style gets new defaults");

// speed changes duration
tl = E.updateShot(tl, 1, { speed: 2 });
assert.equal(tl.duration, 7);
assert.equal(tl.shots[1].end, 7);

// split
tl = E.splitAt(tl, 2);
assert.equal(tl.shots.length, 3);
assert.equal(tl.shots[0].out_s, 4);
assert.equal(tl.shots[1].in_s, 4);
assert.equal(tl.duration, 7);

// trim end of first clip by -1s
tl = E.trimShot(tl, 0, "end", -1);
assert.equal(tl.shots[0].end, 1);
assert.equal(tl.duration, 6);
// trim can't go below the minimum
tl = E.trimShot(tl, 0, "end", -10);
assert.ok(tl.shots[0].end >= E.MIN_CLIP - 0.001);

// clamp to clip duration
const t2 = E.trimShot(E.normalize(v1), 0, "end", 100, 7);
assert.equal(t2.shots[0].out_s, 7);

// move + remove + duplicate
tl = E.moveShot(tl, 2, 0);
assert.equal(tl.shots[0].clip_id, "c1");
assert.equal(tl.shots[0].start, 0);
tl = E.duplicateShot(tl, 0);
assert.equal(tl.shots.length, 4);
assert.notEqual(tl.shots[0].id, tl.shots[1].id);
tl = E.removeShot(tl, 1);
assert.equal(tl.shots.length, 3);

// texts clamp to new duration
assert.ok(tl.texts.every((t) => t.end <= tl.duration + 1e-9));

// text ops
tl = E.addText(tl, 1, "Hello world");
const added = tl.texts.find((t) => t.text === "Hello world");
assert.ok(added);
tl = E.toggleHighlight(tl, added.id, "world");
assert.deepEqual(tl.texts.find((t) => t.id === added.id).highlight, ["world"]);
tl = E.updateText(tl, added.id, { text: "Hello there" });
assert.deepEqual(tl.texts.find((t) => t.id === added.id).highlight, [], "highlight dropped when word removed");
tl = E.setTextStyle(tl, added.id, { color: "#ff0000", size: 99, font: "Comic Sans" });
const st = E.styleFor(tl, tl.texts.find((t) => t.id === added.id));
assert.equal(st.color, "#ff0000");
assert.equal(st.size, 14);
assert.equal(st.font, "Inter");
tl = E.retimeText(tl, added.id, -5, 0.1);
const rt = tl.texts.find((t) => t.id === added.id);
assert.equal(rt.start, 0);
assert.ok(rt.end - rt.start >= E.MIN_TEXT - 1e-9);

// fit to duration
const f = E.fitToDuration(E.normalize(v1), 15, { c0: 100, c1: 100 });
assert.equal(f.duration, 15);
assert.equal(f.texts[1].end, 15);

// swap keeps length
const sw = E.swapShot(E.normalize(v1), 0, { id: "m9", clip_id: "c9", start_s: 10, end_s: 20, description: "x", framing: null, shows_person: false, proxy_path: "p9" });
assert.equal(sw.shots[0].out_s - sw.shots[0].in_s, 4);
assert.equal(sw.shots[0].in_s, 13);
assert.equal(sw.duration, 10);

// snap texts
const sn = E.snapTextsToShots(E.splitAt(E.normalize(v1), 2));
assert.equal(sn.texts[0].start, 0);
assert.equal(sn.texts[sn.texts.length - 1].end, sn.duration);

// pillars + brand
const B = await import("./brand.ts");
const p = { pillars: [{ name: "A", weight: 50 }, { name: "B", weight: 25 }, { name: "C", weight: 25 }] };
const picks = B.pickPillars(p, 4, []);
assert.equal(picks.filter((x) => x === "A").length, 2);
assert.deepEqual(B.pickPillars(p, 1, ["A", "A"]), ["B"]);
assert.ok(B.completeness({}) === 0 && B.completeness({ brand: { name: "x" } }) === 10);
const merged = B.mergeProfile({ voice: { tone: ["warm"], do: ["a"] } }, { voice: { tone: ["expert"] }, goals: [] });
assert.deepEqual(merged.voice, { tone: ["expert"], do: ["a"] });
assert.equal(B.shotRange({ editing: { pace: "fast" } }).max, 2.8);

console.log("edit + brand tests passed");
