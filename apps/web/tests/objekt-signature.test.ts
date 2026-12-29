import { expect, test } from "bun:test";
import { readdir } from "node:fs/promises";
import { objektSignatures, SIGNED_MEMBERS } from "../src/lib/universal/objekt-signature";

// a member without a file leaves a gap on the back, and a file without a member is never drawn
test("every signed member has a traced signature, and every signature a member", async () => {
  const files = await readdir(`${import.meta.dir}/../public/objekt-back/signatures`);
  expect(new Set(SIGNED_MEMBERS.map((member) => `${member.toLowerCase()}.svg`))).toEqual(
    new Set(files),
  );
});

// `members` is alphabetical, so the order has to come from the members' numbers
test("a Unit is signed in the order its label names the members", () => {
  const unit = { class: "Unit", members: ["JuHo", "TaeIn", "id4 X id6"] };
  expect(objektSignatures(unit).map((signature) => signature.file)).toEqual([
    "taein.svg",
    "juho.svg",
  ]);
});

test("a Unit missing one member's signature goes unsigned", () => {
  expect(objektSignatures({ class: "Unit", members: ["New", "TaeIn", "id4 X id99"] })).toEqual([]);
});
