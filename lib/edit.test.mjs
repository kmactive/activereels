import assert from "node:assert/strict";
import { swapShot, nudgeShot, setText, toggleHighlight, mergeEdit, sanitizeStyle } from "./edit.ts";

const shot = (i, start, end, extra = {}) => ({ id: `s${i}`, moment_id: `m${i}`, clip_id: `c${i}`, clip_name: `clip${i}`, drive_file_id: `d${i}`, in_s: 1, out_s: 1 + (end - start), start, end, description: "x", framing: null, shows_person: false, thumb_path: null, proxy_path: null, why: "w", ...extra });
const base = {
  duration: 10, aspect: "9:16", music: true,
  texts: [{ id: "t0", text: "Why do both say healthy", start: 0, end: 5, highlight: ["healthy"] }, { id: "t1", text: "Check the serving size", start: 5, end: 10, highlight: [] }],
  shots: [shot(0, 0, 5), shot(1, 5, 10)],
  style: sanitizeStyle({}),
};

// swap keeps place and length, centres the action
let t = swapShot(base, 0, { id: "mX", clip_id: "cX", start_s: 10, end_s: 20, description: "new", framing: "face", shows_person: true });
assert.equal(t.shots[0].start, 0); assert.equal(t.shots[0].end, 5);
assert.equal(t.shots[0].in_s, 12.5); assert.equal(t.shots[0].out_s, 17.5);
assert.equal(t.shots[0].moment_id, "mX"); assert.equal(base.shots[0].moment_id, "m0", "original untouched");

// nudge clamps inside the clip
t = nudgeShot(base, 1, -5, 8);
assert.equal(t.shots[1].in_s, 0); assert.equal(t.shots[1].out_s, 5);
t = nudgeShot(base, 1, 10, 8);
assert.equal(t.shots[1].in_s, 3); assert.equal(t.shots[1].out_s, 8);

// text edit drops highlights for removed words; toggle adds/removes
t = setText(base, 0, "Why do both labels lie");
assert.deepEqual(t.texts[0].highlight, []);
t = toggleHighlight(base, 1, "serving,");
assert.deepEqual(t.texts[1].highlight, ["serving"]);
t = toggleHighlight(t, 1, "Serving");
assert.deepEqual(t.texts[1].highlight, []);

// merge ignores timing changes from the browser and rejects count changes
const edited = structuredClone(base);
edited.shots[0].start = 3; edited.shots[0].end = 99; edited.shots[0].in_s = 2;
edited.texts[0].start = 4; edited.texts[0].text = "  New   hook  "; edited.texts[0].highlight = ["hook", "notthere"];
edited.style = { ...edited.style, color: "red", size: 99, position: 2 };
const { timeline: m, momentIds } = mergeEdit(base, edited);
assert.equal(m.shots[0].start, 0); assert.equal(m.shots[0].end, 5); assert.equal(m.shots[0].in_s, 2); assert.equal(m.shots[0].out_s, 7);
assert.equal(m.texts[0].start, 0); assert.equal(m.texts[0].text, "New hook"); assert.deepEqual(m.texts[0].highlight, ["hook"]);
assert.equal(m.style.color, "#ffffff"); assert.equal(m.style.size, 10); assert.equal(m.style.position, 8);
assert.deepEqual(momentIds, ["m0", "m1"]);
const bad = structuredClone(base); bad.shots.pop();
assert.throws(() => mergeEdit(base, bad), /count changed/);
console.log("edit ok");
