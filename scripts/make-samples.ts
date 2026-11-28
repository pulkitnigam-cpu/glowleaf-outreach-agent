// Writes two demo rosters to samples/: a valid 12-creator campaign and a broken one (V1–V6 style errors).
// Usage: npx tsx scripts/make-samples.ts [manager@email] [creator-inbox-prefix@gmail.com]
import fs from "node:fs";
import * as XLSX from "xlsx";

const manager = process.argv[2] ?? "manager@glowleaf.test";
const inbox = process.argv[3]; // e.g. you@gmail.com → you+riya@gmail.com, so a live run lands in inboxes you control
const email = (slug: string) => (inbox ? inbox.replace("@", `+${slug}@`) : `${slug}@creators.test`);
const deadline = new Date(Date.now() + 21 * 86400000).toISOString().slice(0, 10);

const people = [
  ["Riya Kapoor", "Skincare", 10000, 14000], ["Kabir Shah", "Grooming", 9000, 12000], ["Ananya Rao", "Beauty", 12000, 16000],
  ["Meera Iyer", "Skincare", 10000, 14000], ["Arjun Mehta", "Lifestyle", 8000, 11000], ["Zoya Khan", "Beauty", 15000, 20000],
  ["Ishaan Verma", "Fitness", 7000, 9500], ["Tara Menon", "Skincare", 11000, 15000], ["Dev Malhotra", "Grooming", 9500, 13000],
  ["Nisha Pillai", "Wellness", 8500, 12000], ["Rohan Das", "Lifestyle", 10000, 13500], ["Sana Mirza", "Beauty", 13000, 18000],
] as const;

const creators = [["creator_id", "name", "email", "niche", "standard_fee", "max_fee"],
  ...people.map((p, i) => [`C${String(i + 1).padStart(3, "0")}`, p[0], email(p[0].split(" ")[0].toLowerCase()), p[1], p[2], p[3]])];
const invites = [["invite_id", "creator_id", "campaign", "deliverables", "post_deadline", "manager_email"],
  ...people.map((_, i) => [`INV-${String(i + 1).padStart(3, "0")}`, `C${String(i + 1).padStart(3, "0")}`, "Glow Serum Launch", "1 Reel and 2 Stories", deadline, manager])];

function write(path: string, c: unknown[][] | null, inv: unknown[][]) {
  const wb = XLSX.utils.book_new();
  if (c) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(c), "Creators");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(inv), "Invitations");
  XLSX.writeFile(wb, path);
}

fs.mkdirSync("samples", { recursive: true });
write("samples/glowleaf-demo-roster.xlsx", creators, invites);
const broken = creators.map((r) => [...r]);
broken[2][2] = "";            // creator with no email
broken[3][5] = 9000;          // max < standard
const brokenInv = invites.map((r) => [...r]);
brokenInv[4][1] = "C099";     // unknown creator
brokenInv[5][5] = "";         // invite with no manager email
brokenInv.push([...brokenInv[1]]); // duplicate invite
write("samples/glowleaf-broken-roster.xlsx", broken, brokenInv);
console.log("Wrote samples/glowleaf-demo-roster.xlsx and samples/glowleaf-broken-roster.xlsx");
