// What the captain must never see on a review-room page: money, a price, a bill, who pays. One definition for every room suite.
// A bare "token" is allowed on purpose: the output frame's isolation line and the scripts' credentials row say that a GitHub
// token or session key is never exposed, which is not cost; a count of tokens or tokens spent is still refused.
export const NOCOST = /\$\s?\d|US\$|\bcost\b|\bUSD\b|\bprice\b|\d[\d,.]*k? (in |out )?tokens?\b|tokens? (used|spent)|the tokens the|\bpaid\b|\bpays?\b|\bbill(ed|ing)\b|成本|費用|花費|付費|計費|誰付/i;
/** everything the captain can see or hear on the page: text, titles, aria-labels */
export const seen = (p) => p.evaluate(() => document.body.innerText + " " + [...document.querySelectorAll("[title],[aria-label]")].map((e) => (e.getAttribute("title") || "") + " " + (e.getAttribute("aria-label") || "")).join(" "));
