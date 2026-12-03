import { describe, expect, it } from "vitest";
import { estimateCost, validateFind } from "@/lib/sales/find";
import { filterPlaces, isOwnWebsite } from "@/lib/sales/filter";
import { checkDraft, draftMessage, usableFacts } from "@/lib/sales/pitch";
import { detectSignals, interestingLinks, scoreProspect } from "@/lib/sales/qualify";
import { advanceStage, whatsappAllowed } from "@/lib/sales/stages";
import { cleanPatch } from "@/lib/sales/store";
import { area, isDue } from "@/lib/sales/types";

describe("sales stages", () => {
  it("only moves forward and never reopens closed prospects", () => {
    expect(advanceStage("found", "qualified")).toBe("qualified");
    expect(advanceStage("pitched", "qualified")).toBe("pitched");
    expect(advanceStage("paid", "replied")).toBe("paid");
    expect(advanceStage("lost", "replied")).toBe("lost");
    expect(advanceStage("opened", "lost")).toBe("lost");
  });
  it("locks WhatsApp until the clinic replies or opts in", () => {
    expect(whatsappAllowed("pitched", [null, "no_reply"])).toBe(false);
    expect(whatsappAllowed("pitched", ["replied"])).toBe(true);
    expect(whatsappAllowed("replied", [])).toBe(true);
  });
});

describe("sales find filter", () => {
  it("rejects directories, social pages and short links", () => {
    expect(isOwnWebsite("https://smilecare.in")).toBe(true);
    for (const u of ["https://www.practo.com/x", "https://instagram.com/x", "https://tinyurl.com/abc", "https://bit.ly/x"]) {
      expect(isOwnWebsite(u)).toBe(false);
    }
  });
  it("keeps only well-rated clinics with their own site", () => {
    const base = { title: "A", placeId: "p1", totalScore: 4.6, reviewsCount: 300, website: "https://a.in", categoryName: "Dentist" };
    const r = filterPlaces([base, { ...base, placeId: "p2", totalScore: 4.0 }, { ...base, placeId: "p3", website: "https://tinyurl.com/x" }], "Chennai");
    expect(r.kept.map((k) => k.place_id)).toEqual(["p1"]);
    expect(r.total).toBe(3);
  });
  it("enforces the spend guard", () => {
    expect(() => validateFind({ city: "Chennai", max: 201, confirmed: true })).toThrow(/capped/);
    expect(() => validateFind({ city: "Chennai", max: 180, confirmed: false })).toThrow(/confirmation/);
    expect(() => validateFind({ city: "Chennai", max: 180, confirmed: true })).not.toThrow();
    expect(() => validateFind({ city: "", max: 10, confirmed: false })).toThrow(/city/);
    expect(estimateCost(100)).toBe(0.4);
  });
});

describe("sales qualify", () => {
  const HOME = `<html><head><script src="https://embed.tawk.to/abc"></script></head>
  <body><p>We offer Dental Implants and Invisalign clear aligners.</p><p>Mon-Sat 10 am - 8:30 pm</p>
  <a href="/treatments/implants">Implants</a><a href="https://other.com/about">x</a></body></html>`;
  it("records evidence and source for each signal", () => {
    const f = detectSignals([{ url: "https://smile.in/", html: HOME }]);
    expect(f.implants).toMatchObject({ found: true, source: "https://smile.in/" });
    expect(f.open_evenings.found).toBe(true);
    expect(f.no_chat_widget.found).toBe(false);
  });
  it("scores 0-100 and keeps site errors", () => {
    const full = scoreProspect({ rating: 5, review_count: 1000, maps_url: "m" }, detectSignals([{ url: "u", html: "<p>implants aligners smile design our branches 9 pm வணக்கம்</p>" }]));
    expect(full.score).toBe(100);
    const bare = scoreProspect({ rating: 4.3, review_count: 100, maps_url: null }, null, "Could not read website");
    expect(bare.score).toBe(0);
    expect(bare.reasons.site_error).toBe("Could not read website");
  });
  it("follows only relevant same-site links", () => {
    expect(interestingLinks(HOME, "https://smile.in/")).toEqual(["https://smile.in/treatments/implants"]);
  });
});

describe("sales pitch", () => {
  const p = {
    name: "Smile Care", city: "Chennai", rating: 4.8, review_count: 420, maps_url: "https://maps/x",
    score_reasons: JSON.stringify({ implants: { found: true, source: "https://smile.in/" }, aligners: { found: false } }),
  };
  it("uses only sourced facts", () => {
    expect(usableFacts(p).map((f) => f.key)).toEqual(["google", "implants"]);
    const { content } = draftMessage(p, "email");
    expect(content).toMatch(/implants/);
    expect(content).not.toMatch(/aligners/);
  });
  it("allows appointment booking now that it has shipped", () => {
    expect(checkDraft("We can also take appointment booking for you.").errors).toEqual([]);
    expect(draftMessage(p, "email").content).toMatch(/appointment/);
  });
  it("flags placeholders until the demo is ready", () => {
    expect(checkDraft(draftMessage(p, "instagram").content).warnings.join(" ")).toMatch(/demo link/);
    expect(checkDraft(draftMessage({ ...p, demo_url: "https://botly.in/demo/x", sender: "Asha" }, "instagram").content).warnings).toEqual([]);
  });
});

describe("sales store validation", () => {
  it("rejects unknown fields, stages, scores and ids", () => {
    expect(() => cleanPatch({ name: "x" })).toThrow(/cannot be edited/);
    expect(() => cleanPatch({ stage: "won" })).toThrow(/Unknown stage/);
    expect(() => cleanPatch({ score: 101 })).toThrow(/0-100/);
    expect(() => cleanPatch({ demo_site_id: "nope" })).toThrow(/UUID/);
    expect(cleanPatch({ next_action: "  ", next_action_at: "" })).toEqual({ next_action: null, next_action_at: null });
  });
});

describe("sales helpers", () => {
  it("shortens addresses to the locality", () => {
    expect(area("12, 2nd St, Anna Nagar, Chennai, Tamil Nadu 600040, India", "Chennai")).toBe("Anna Nagar");
  });
  it("treats today and earlier as due", () => {
    const now = new Date("2026-12-03T10:00:00");
    expect(isDue("2026-12-03T18:00:00", now)).toBe(true);
    expect(isDue("2026-12-05T09:00:00", now)).toBe(false);
    expect(isDue(null, now)).toBe(false);
  });
});
