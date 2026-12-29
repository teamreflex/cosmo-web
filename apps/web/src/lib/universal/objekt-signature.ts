/**
 * Members whose signature is traced in `public/objekt-back/signatures`, which has a file named
 * after each of them. A Unit back carries its two in the order COSMO numbers the members (S1, S2),
 * so each artist's members are listed in that order.
 */
export const SIGNED_MEMBERS = [
  "SeoYeon",
  "HyeRin",
  "JiWoo",
  "ChaeYeon",
  "YooYeon",
  "SooMin",
  "NaKyoung",
  "YuBin",
  "Kaede",
  "DaHyun",
  "Kotone",
  "YeonJi",
  "Nien",
  "SoHyun",
  "Xinyu",
  "Mayu",
  "Lynn",
  "JooBin",
  "HaYeon",
  "ShiOn",
  "ChaeWon",
  "Sullin",
  "SeoAh",
  "JiYeon",
  "HeeJin",
  "HaSeul",
  "KimLip",
  "JinSoul",
  "Choerry",
  "DoHun",
  "HeeJu",
  "SunJae",
  "TaeIn",
  "JaeYoung",
  "JuHo",
  "JiWoon",
  "HwanHee",
  "CheongMyeong",
  "Towa",
  "KyuHyuk",
  "NuRi",
  "SeongJun",
  "YeJoon",
  "GyeongBeen",
  "EunSoo",
  "GiWoong",
  "JooHeon",
  "GyungHo",
  "EunChan",
  "EunSung",
  "DoHyung",
  "GyeongRyul",
  "JiHoo",
  "YoonSung",
  "Kenshiro",
  "DongHyuk",
  "JeongHan",
  "HyeongJun",
  "MinGyeol",
];

/**
 * Boxes a signature file is drawn in, in hundredths of the back's width.
 */
const MEMBER_BOX = { top: 86.796, left: 0, width: 55.402, height: 44.321 };

/**
 * The boxes of a Unit's two signatures. MODHAUS sizes and places every member's by hand, so these
 * are the averages over the real Unit backs.
 */
const UNIT_FIRST_BOX = { top: 88.706, left: 1.745, width: 35.845, height: 28.676 };
const UNIT_SECOND_BOX = { top: 99.037, left: 17.14, width: 36.731, height: 29.385 };

function signatureFile(member: string) {
  return `${member.toLowerCase()}.svg`;
}

/**
 * The signatures on a collection's back and where they go. None for a group's objekt, or for one
 * with a member who isn't traced yet.
 */
export function objektSignatures(collection: { class: string; members: string[] }) {
  const [first, second] = SIGNED_MEMBERS.filter((member) => collection.members.includes(member));
  if (first === undefined) return [];
  if (collection.class !== "Unit") return [{ file: signatureFile(first), ...MEMBER_BOX }];
  if (second === undefined) return [];
  return [
    { file: signatureFile(first), ...UNIT_FIRST_BOX },
    { file: signatureFile(second), ...UNIT_SECOND_BOX },
  ];
}
