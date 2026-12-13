import assert from "node:assert/strict";
import { allocateSegments, splitSegment, MIN_SHOT } from "./timing.ts";
const sum = (a) => Math.round(a.reduce((x, y) => x + y, 0) * 10) / 10;
for (const total of [15, 30, 45]) {
  for (const texts of [["Hook here"], ["The dental industry is a money making machine", "Here's what they don't tell you", "Ask for this instead", "Follow for more"], ["a","b","c","d","e"]]) {
    const segs = allocateSegments(texts, total);
    assert.equal(sum(segs), total, `sum ${total}`);
    segs.forEach((s) => assert.ok(s >= Math.min(MIN_SHOT, total / texts.length) - 0.11, `min ${s}`));
    for (const s of segs) {
      const shots = splitSegment(s);
      assert.equal(sum(shots), Math.round(s * 10) / 10);
      shots.forEach((x) => assert.ok(x <= 5.01 && (x >= MIN_SHOT - 0.11 || shots.length === 1), `shot ${x} of ${s}`));
    }
    console.log(total, texts.length, segs.join(" | "), "→", segs.map((d) => splitSegment(d)).map((x) => x.join("+")).join(" | "));
  }
}
console.log("timing ok");
