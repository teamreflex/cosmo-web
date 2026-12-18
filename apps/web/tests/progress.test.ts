import { expect, test } from "bun:test";
import { topMembers } from "../src/lib/universal/progress";

test("topMembers keeps five members by completion, then by objekts owned", () => {
  const members = new Set([
    "SeoYeon",
    "YooYeon",
    "HaYeon",
    "Nien",
    "Kaede",
    "JiWoo",
  ]);
  expect(
    topMembers(
      [
        { name: "Assemble24", count: 900 },
        { name: "SeoYeon", count: 40 },
        { name: "YooYeon", count: 30 },
        { name: "HaYeon", count: 20 },
        { name: "Nien", count: 10 },
        { name: "Kaede", count: 300 },
        { name: "JiWoo", count: 5 },
      ],
      [
        { member: "SeoYeon", count: 20, total: 400 },
        { member: "YooYeon", count: 100, total: 400 },
        { member: "HaYeon", count: 20, total: 400 },
        { member: "Nien", count: 50, total: 100 },
        { member: "JiWoo", count: 1, total: 400 },
      ],
      (name) => members.has(name),
    ).map((stat) => stat.name),
  ).toEqual(["Nien", "YooYeon", "SeoYeon", "HaYeon", "JiWoo"]);
});
