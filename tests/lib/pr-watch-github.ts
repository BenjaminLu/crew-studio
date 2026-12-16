// A fictional GitHub for the Pull requests unit (docs/units/pr-watch.md): three repositories the captain watches
// (northwind/checkout-api, northwind/web-app, northwind/ledger), one it does not (northwind/platform-issues: issues only),
// an infrastructure repository holding the production image tag (northwind/infra), and a single watched pull request in
// northwind/mobile. Every name is invented. Only the GitHub REST/GraphQL shapes Studio reads are answered; anything else
// is a 404 and is recorded in `unknown`, every request in `calls`. One write is answered: PATCH of a pull request body.
import { createHash } from "node:crypto";

export const ME = "skipper";
export const sha = (s: string) => createHash("sha1").update(s).digest("hex");
const T0 = Date.parse("2026-11-01T08:00:00Z");
const at = (h: number) => new Date(T0 + h * 3600_000).toISOString();

type Pr = { repo: string; number: number; title: string; user: string; assignees?: string[]; draft?: boolean; state?: "open" | "closed"; merged?: boolean; base?: string; headRef?: string;
  body?: string; commits: { sha: string; at: string; login: string }[]; reviews?: { user: string; state: string; commit: string; at: string }[];
  comments?: { user: string; body: string; at: string }[]; files?: string[]; checks?: { name: string; conclusion: string; at: string }[]; labels?: string[];
  closing?: { repo: string; number: number; title: string; state: string }[]; timeline?: any[]; created: string; mergedAt?: string;
  /** a merged pull request's patches by file (what the release brief scans) */ patches?: Record<string, string>;
  github?: { reviewDecision?: string | null; mergeState?: string; requested?: string[]; ci?: string; ciOnOlderHead?: boolean } };
const two = (n: string, h = 0) => [{ sha: sha(`${n}-1`), at: at(h), login: ME }, { sha: sha(`${n}-2`), at: at(h + 1), login: ME }];
const head = (p: Pr) => p.commits.at(-1)!.sha;

export function fixtureData() {
  const qa = (h: string) => ({ name: "deploy/qa", conclusion: "success", at: at(30) });
  const bot = (c: string) => ({ user: "review-bot", state: "COMMENTED", commit: c, at: at(20) });
  const prs: Pr[] = [];
  const add = (p: Omit<Pr, "created"> & { created?: string }) => { const q = { created: at(prs.length), base: "main", headRef: `topic-${p.number}`, ...p } as Pr; prs.push(q); return q; };
  const ca = "northwind/checkout-api";
  // 11 draft: on hold
  { const c = two("ca11"); add({ repo: ca, number: 11, title: "Draft: retry budget per tenant", user: ME, draft: true, commits: c, reviews: [bot(c[1].sha)], checks: [qa(c[1].sha)], files: ["src/retry.ts"] }); }
  // 12 changes requested by ana: fix
  { const c = two("ca12"); add({ repo: ca, number: 12, title: "Idempotency key on capture retries", user: ME, commits: c, reviews: [bot(c[1].sha), { user: "ana", state: "CHANGES_REQUESTED", commit: c[1].sha, at: at(21) }], checks: [qa(c[1].sha)], files: ["src/capture.ts"],
    body: "Fixes https://github.com/northwind/platform-issues/issues/7" }); }
  // 13 the required reviewer (review-bot) has not reviewed: wait for it
  { const c = two("ca13"); add({ repo: ca, number: 13, title: "Price impact field on quotes", user: ME, commits: c, reviews: [], checks: [qa(c[1].sha)], files: ["src/quote.ts"] }); }
  // 14 depends on 15 (a Depends-on line): wait for it
  { const c = two("ca14"); add({ repo: ca, number: 14, title: "Checkout page shows retry state", user: ME, commits: c, reviews: [bot(c[1].sha)], checks: [qa(c[1].sha)], files: ["web/retry.tsx"],
    body: "Shows the retry state.\n\nDepends-on: #15" }); }
  // 15 assigned to the captain, opened by lee; its head runs in no pre-production environment: deploy
  { const c = two("ca15"); add({ repo: ca, number: 15, title: "Order lock across replicas", user: "lee", assignees: [ME], commits: c, reviews: [bot(c[1].sha)], checks: [], files: ["src/lock.ts"] }); }
  // 16 evidence says FAIL: fix (never ready)
  { const c = two("ca16"); add({ repo: ca, number: 16, title: "Fee lookup returns an error instead of panicking", user: ME, commits: c, reviews: [bot(c[1].sha), { user: "ana", state: "APPROVED", commit: c[1].sha, at: at(22) }, { user: "rel-ray", state: "APPROVED", commit: c[1].sha, at: at(22) }],
    checks: [qa(c[1].sha)], files: ["src/fees.ts"], comments: [{ user: "qa-lin", body: `## Result: FAIL\n\nTested ${c[1].sha.slice(0, 7)}: the fee lookup still panics on an empty currency.`, at: at(25) }] }); }
  // 17 evidence for an older head: test only the change since that commit; on staging through the branch detector
  { const c = two("ca17"); add({ repo: ca, number: 17, title: "Ledger export adds the currency", user: ME, commits: c, reviews: [bot(c[1].sha)], checks: [qa(c[1].sha)], files: ["src/export.ts"],
    comments: [{ user: "qa-lin", body: `**PASS**\n\nVerified on ${c[0].sha.slice(0, 7)}.`, at: at(0.5) }] }); }
  // 18 evidence passes on the head; approvals missing: its author's own approval and a stale one; on qa and production (file)
  { const c = two("ca18"); add({ repo: ca, number: 18, title: "Settings page uses the new permission check", user: ME, commits: c,
    reviews: [bot(c[1].sha), { user: ME, state: "APPROVED", commit: c[1].sha, at: at(22) }, { user: "bo", state: "APPROVED", commit: c[0].sha, at: at(0.5) }],
    checks: [qa(c[1].sha)], files: ["docs/permissions.md", "src/settings.ts"], comments: [{ user: "qa-lin", body: "Result: PASS (conditional on the copy review)\n\nnothing else", at: at(26) }, { user: "qa-lin", body: `# PASS\nhead ${c[1].sha.slice(0, 8)}`, at: at(27) }],
    timeline: [{ event: "cross-referenced", source: { issue: { html_url: "https://github.com/northwind/platform-issues/issues/8", title: "Retry storms after deploys", state: "open" } } }] }); }
  // 19 everything satisfied: ready to merge; on dev through a deployment
  { const c = two("ca19"); add({ repo: ca, number: 19, title: "Capture retries back off", user: ME, commits: c,
    reviews: [bot(c[1].sha), { user: "ana", state: "APPROVED", commit: c[1].sha, at: at(22) }, { user: "rel-ray", state: "APPROVED", commit: c[1].sha, at: at(23) }],
    checks: [qa(c[1].sha)], files: ["src/capture.ts"], comments: [{ user: "qa-lin", body: `## Verdict: PASS\n\nTested ${c[1].sha.slice(0, 10)}.`, at: at(28) }],
    body: "Backs off. See https://github.com/northwind/platform-issues/issues/7", closing: [{ repo: "northwind/web-app", number: 2, title: "Retries hammer the API", state: "OPEN" }] }); }
  // 20 opened by someone else, not assigned: not in the set; 9 closed: not in the set
  { const c = two("ca20"); add({ repo: ca, number: 20, title: "Someone else's change", user: "lee", commits: c }); }
  { const c = two("ca9"); add({ repo: ca, number: 9, title: "Closed change", user: ME, state: "closed", commits: c }); }
  // web-app: classic protection dismisses stale approvals; ana's approval on the older head does not count
  { const c = two("wa30"); add({ repo: "northwind/web-app", number: 30, title: "Login copy rewrite", user: ME, commits: c, github: { ci: "FAILURE" }, reviews: [bot(c[1].sha), { user: "ana", state: "APPROVED", commit: c[0].sha, at: at(0.5) }],
    checks: [qa(c[1].sha)], files: ["src/login.tsx"], comments: [{ user: "qa-lin", body: "Looked at it, will finish tomorrow", at: at(29) }] }); }
  // ledger: its branch protection cannot be read without admin (404 "Not Found"); its ruleset asks for one approval and a
  // team named only by id (88), whose name Studio looks up
  { const c = two("lg40"); add({ repo: "northwind/ledger", number: 40, title: "Statements in the account currency", user: ME, commits: c, reviews: [bot(c[1].sha)], github: { reviewDecision: "REVIEW_REQUIRED", requested: ["northwind/finance"], ciOnOlderHead: true }, checks: [qa(c[1].sha)], files: ["src/statement.ts"],
    comments: [{ user: "qa-lin", body: `### PASS\non ${c[1].sha.slice(0, 7)}`, at: at(29) }] }); }
  // a single watched pull request by someone else, outside the watched repositories
  { const c = two("mb5"); add({ repo: "northwind/mobile", number: 5, title: "App checkout uses the new retry API", user: "lee", commits: c, reviews: [bot(c[1].sha)], checks: [qa(c[1].sha)], files: ["app/checkout.ts"] }); }
  // merged pull requests, followed until production. Merge dates are relative to the real clock (the server reads them
  // against it): 21 is on staging, 22 (depends on 21) nowhere yet, 23 on staging and in production, 24 is someone else's
  const ago = (days: number) => new Date(Date.now() - days * 86400_000).toISOString();
  { const c = two("ca21"); add({ repo: ca, number: 21, title: "Remove the minimum trade amount", user: ME, state: "closed", merged: true, mergedAt: ago(2), commits: c, files: ["src/limits.ts", "src/metrics.go"],
    body: "Drops the floor.\n\n## Rollout\nSet LIMITS_SECRET in production before the new image starts.\n\n## Tests\nunit",
    patches: { "src/limits.ts": "@@ -1,1 +1,2 @@\n const a = 1;\n+const s = process.env.LIMITS_SECRET;", "src/metrics.go": "@@ -10,0 +11,1 @@\n+var rejected = promauto.NewCounterVec(prometheus.CounterOpts{Name: \"trades_rejected_total\"}, []string{\"reason\"})" } }); }
  { const c = two("ca22"); add({ repo: ca, number: 22, title: "Orders gain a cas_version field", user: ME, state: "closed", merged: true, mergedAt: ago(1), commits: c, files: ["migrations/0042_orders_cas.sql", "src/orders.ts"], body: "Adds the column.\n\nDepends-on: #21",
    patches: { "migrations/0042_orders_cas.sql": "@@ -0,0 +1,1 @@\n+ALTER TABLE orders ADD COLUMN cas_version int;" } }); }
  { const c = two("ca23"); add({ repo: ca, number: 23, title: "Quote precision fix", user: ME, state: "closed", merged: true, mergedAt: ago(5), commits: c, files: ["src/quote.ts"] }); }
  { const c = two("ca24"); add({ repo: ca, number: 24, title: "Someone else's merged change", user: "lee", state: "closed", merged: true, mergedAt: ago(1), commits: c }); }

  const issues: Record<string, { title: string; state: string }> = { "northwind/platform-issues#7": { title: "Capture retries double-charge", state: "open" }, "northwind/web-app#2": { title: "Retries hammer the API", state: "open" } };
  const rules: Record<string, any> = {
    "northwind/checkout-api": { rulesets: [{ type: "pull_request", parameters: { required_approving_review_count: 2, require_code_owner_review: true, require_last_push_approval: false, dismiss_stale_reviews_on_push: false,
      required_reviewers: [{ reviewer: { type: "Team", id: 77, slug: "release" }, minimum_approvals: 1, file_patterns: ["*"] }] } }], protection: { status: 404, body: { message: "Branch not protected" } },
      codeowners: "# owners\n* @northwind/payments\n/docs/ @dana\n" },
    "northwind/web-app": { rulesets: [], protection: { status: 200, body: { required_pull_request_reviews: { required_approving_review_count: 1, dismiss_stale_reviews: true, require_code_owner_reviews: false } } } },
    "northwind/ledger": { rulesets: [{ type: "pull_request", parameters: { required_approving_review_count: 1, require_code_owner_review: false, require_last_push_approval: false, dismiss_stale_reviews_on_push: true,
      required_reviewers: [{ reviewer: { type: "Team", id: 88 }, minimum_approvals: 1, file_patterns: ["*"] }] } }], protection: { status: 404, body: { message: "Not Found" } } },
    "northwind/mobile": { rulesets: [], protection: { status: 404, body: { message: "Branch not protected" } } },
  };
  const teams: Record<string, string[]> = { "northwind/payments": ["ana", "bo"], "northwind/release": ["rel-ray"], "northwind/finance": ["fin-fay"] };
  const teamIds: Record<string, string> = { "88": "northwind/finance" };
  const find = (repo: string, n: number) => prs.find((p) => p.repo === repo && p.number === n);
  const deployments = [
    { id: 501, repo: ca, environment: "dev", ref: "topic-19", sha: head(find(ca, 19)!), state: "success" },
    { id: 502, repo: ca, environment: "staging", ref: "staging", sha: sha("staging-tip"), state: "success" },
    // a newer staging deployment from another ref that failed: the environment stays on what 502 deployed
    { id: 503, repo: ca, environment: "staging", ref: "hotfix", sha: sha("hotfix-tip"), state: "failure" },
    // "preproduction" is a test environment, not production
    { id: 504, repo: ca, environment: "preproduction", ref: "preprod", sha: sha("preprod-tip"), state: "success" },
  ];
  // the staging branch's tip contains #17's head (it was merged into staging)
  const merge = (p: Pr) => sha(`${p.repo}#${p.number}-merge`);
  // the repository's tags, newest first as GitHub lists them: v1.4.1 carries 21 and 22 but its CI failed, v1.4.0 carries
  // both, v1.3.0 only 21
  const tags: Record<string, { name: string; sha: string }[]> = { [ca]: [{ name: "v1.4.1", sha: sha("tag-v1.4.1") }, { name: "v1.4.0", sha: sha("tag-v1.4.0") }, { name: "v1.3.0", sha: sha("tag-v1.3.0") }] };
  const redCi = [sha("tag-v1.4.1")];
  const contains: Record<string, string[]> = { [sha("staging-tip")]: [head(find(ca, 17)!), merge(find(ca, 21)!), merge(find(ca, 23)!)], [head(find(ca, 18)!)]: [merge(find(ca, 23)!)] };
  const files: Record<string, string> = { "northwind/infra/deploy/prod.yaml": `app:\n  image: registry.example/checkout:${head(find(ca, 18)!).slice(0, 12)}\n` };
  // the repositories' own GitHub environments (used when the settings name none)
  const envs: Record<string, string[]> = { [ca]: ["production", "dev", "staging", "preproduction"] };
  Object.assign(contains, { [sha("tag-v1.4.1")]: [merge(find(ca, 21)!), merge(find(ca, 22)!)], [sha("tag-v1.4.0")]: [merge(find(ca, 21)!), merge(find(ca, 22)!)], [sha("tag-v1.3.0")]: [merge(find(ca, 21)!)] });
  // a pull request a suite adds while it runs (the revert checks): two commits by its author, merged ones closed
  const more = (repo: string, number: number, title: string, user: string, o: { state?: "open" | "closed"; merged?: boolean; body?: string; base?: string; headRef?: string } = {}) =>
    add({ repo, number, title, user, commits: two(`${repo}#${number}`).map((c) => ({ ...c, login: user })), ...(o.merged ? { state: "closed", merged: true, mergedAt: ago(1) } : { state: o.state ?? "open" }), ...(o.body ? { body: o.body } : {}),
      ...(o.base ? { base: o.base } : {}), ...(o.headRef ? { headRef: o.headRef } : {}) });
  // each repository's default branch (GitHub's base.repo.default_branch and GET /repos/<repo>): "main" unless set here
  const defaultBranch: Record<string, string> = {};
  // the repositories the token can read (GET /user/repos, newest push first): offered as a config repository by name
  const userRepos: string[] = [];
  // more commits a repository has (besides its pull requests' commits, merges and tags): image tags name them
  const commits: Record<string, string[]> = {};
  // a config repository's commits (newest first), each with its changed files and patches: GET /commits?path= and /commits/<sha>
  const cfgCommits: { repo: string; sha: string; files: { filename: string; patch: string }[] }[] = [];
  return { cfgCommits, commits, prs, issues, rules, teams, teamIds, deployments, contains, files, head, find, envs, merge, tags, redCi, more, defaultBranch, userRepos };
}

export function prWatchGitHub(data = fixtureData()) {
  const calls: { method: string; path: string; body?: any }[] = [], unknown: string[] = [];
  let rateLimited = false;
  const json = (v: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json", ...headers } });
  const nf = () => json({ message: "Not Found" }, 404);
  const pullJson = (p: Pr) => ({ number: p.number, title: p.title, body: p.body ?? "", state: p.state ?? "open", draft: !!p.draft, merged_at: p.merged ? p.mergedAt ?? at(40) : null, merge_commit_sha: p.merged ? data.merge(p) : null, user: { login: p.user }, assignees: (p.assignees ?? []).map((l) => ({ login: l })),
    requested_reviewers: [], labels: (p.labels ?? []).map((name) => ({ name })), base: { ref: p.base ?? "main", repo: { full_name: p.repo, ...(knobs.noDefaultBranch ? {} : { default_branch: data.defaultBranch[p.repo] ?? "main" }) } }, head: { ref: p.headRef, sha: data.head(p) }, created_at: p.created, changed_files: (p.files ?? []).length, html_url: `https://github.com/${p.repo}/pull/${p.number}` });
  const page = (list: any[], q: URLSearchParams) => { const per = Number(q.get("per_page") ?? 30), pg = Number(q.get("page") ?? 1); return list.slice((pg - 1) * per, pg * per); };
  // GET answers carry an ETag; a matching If-None-Match gets a 304 (counted in notModified)
  let notModified = 0;
  // knobs: a PATCH whose kept body differs from what was sent, a slow GET of one pull request, an unreadable CODEOWNERS
  const knobs = { tamper: false, slowPull: null as null | { path: string; ms: number }, codeownersFail: false, normalizeOnPatch: false, reviewsFail: null as null | number, hugeClosed: false, noDefaultBranch: false, treeTruncated: false, treeTooBig: false, graphqlMaxObjects: 0, contentsFail: null as null | string };
  // every commit a repository has: its pull requests' commits and merges, its tags, `commits`
  const knownCommits = (repo: string) => [...data.prs.filter((x) => x.repo === repo).flatMap((x) => [...x.commits.map((c) => c.sha), ...(x.merged ? [data.merge(x)] : [])]), ...(data.tags[repo] ?? []).map((t) => t.sha), ...(data.commits[repo] ?? [])];
  const server = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(req) {
    const res = await answer(req);
    if (req.method !== "GET" || res.status !== 200) return res;
    const text = await res.text(), etag = `"${sha(text)}"`;
    if (req.headers.get("if-none-match") === etag) { notModified++; return new Response(null, { status: 304, headers: { etag } }); }
    return new Response(text, { status: 200, headers: { "content-type": "application/json", etag } });
  } });
  async function answer(req: Request): Promise<Response> {
    const u = new URL(req.url), p = u.pathname, q = u.searchParams, method = req.method;
    let body: any; if (method !== "GET") { try { body = await req.json(); } catch {} }
    calls.push({ method, path: p + u.search, body });
    if (req.headers.get("authorization") !== "Bearer fixture-token") return json({ message: "Bad credentials" }, 401);
    if (rateLimited) return json({ message: "API rate limit exceeded" }, 403, { "x-ratelimit-remaining": "0" });
    if (method === "GET" && p === "/user") return json({ login: ME });
    // GraphQL objects by expression (`<ref>:<path>`, the ref ignored): a file's text, or a folder's entries, for any
    // repository holding `files`; repositories aliased repository(owner:"o",name:"n"), objects aliased in each
    if (method === "POST" && p === "/graphql" && /object\(expression:/.test(String(body?.query ?? ""))) {
      const query = String(body.query), out: Record<string, any> = {}, str = (x: string) => JSON.parse(x);
      // graphqlMaxObjects: an answer for more objects than this is over the 1 MB Studio reads
      if (knobs.graphqlMaxObjects && (query.match(/:object\(/g) ?? []).length > knobs.graphqlMaxObjects) return json({ data: {}, padding: "x".repeat(1_100_000) });
      const reps = [...query.matchAll(/(\w+):repository\(owner:("(?:[^"\\]|\\.)*"),name:("(?:[^"\\]|\\.)*")\)/g)];
      reps.forEach((m, i) => { const repo = `${str(m[2])}/${str(m[3])}`, part = query.slice(m.index!, reps[i + 1]?.index ?? query.length), o: Record<string, any> = {};
        for (const x of part.matchAll(/(\w+):object\(expression:("(?:[^"\\]|\\.)*")\)\{\.\.\.on (Blob|Tree|Commit)/g)) {
          const expr: string = str(x[2]);
          if (x[3] === "Commit") { const hit = /^[0-9a-f]{7,40}$/.test(expr) ? knownCommits(repo).find((c) => c.startsWith(expr)) : undefined; o[x[1]] = hit ? { oid: hit } : null; continue; }
          const path = expr.slice(expr.indexOf(":") + 1).replace(/\/+$/, ""), pre = `${repo}/${path ? `${path}/` : ""}`;
          if (x[3] === "Blob") { const t = data.files[`${repo}/${path}`]; o[x[1]] = t == null ? null : { text: t }; continue; }
          const kids = new Map<string, any>();
          for (const f of Object.keys(data.files)) if (f.startsWith(pre)) { const rel = f.slice(pre.length), name = rel.split("/")[0];
            kids.set(name, rel.includes("/") ? { name, type: "tree", object: {} } : { name, type: "blob", object: { byteSize: data.files[f].length } }); }
          o[x[1]] = kids.size ? { entries: [...kids.values()] } : null; }
        out[m[1]] = o; });
      return json({ data: out }); }
    if (method === "POST" && p === "/graphql") { const v = body?.variables ?? {}; const pr = data.find(`${v.o}/${v.r}`, v.n);
      return json({ data: { repository: { pullRequest: pr ? { commits: { nodes: [{ commit: { oid: pr.github?.ciOnOlderHead ? pr.commits[0].sha : data.head(pr), statusCheckRollup: pr.github?.ci ? { state: pr.github.ci } : pr.checks?.length ? { state: pr.checks.some((c) => c.conclusion === "failure") ? "FAILURE" : "SUCCESS" } : null } }] }, reviewDecision: pr.github?.reviewDecision ?? null, mergeStateStatus: pr.github?.mergeState ?? "BLOCKED",
        reviewRequests: { nodes: (pr.github?.requested ?? []).map((x: string) => x.includes("/") ? { requestedReviewer: { __typename: "Team", slug: x.split("/")[1], organization: { login: x.split("/")[0] } } } : { requestedReviewer: { __typename: "User", login: x } }) },
        closingIssuesReferences: { nodes: (pr.closing ?? []).map((c) => ({ number: c.number, title: c.title, state: c.state, url: `https://github.com/${c.repo}/issues/${c.number}`, repository: { nameWithOwner: c.repo } })) } } : null } } }); }
    if (method === "GET" && p === "/user/repos") return json(page(data.userRepos.map((full_name) => ({ full_name })), q));
    let m = /^\/repos\/([^/]+)\/([^/]+)(\/.*)?$/.exec(p); if (!m) { if ((m = /^\/teams\/(\d+)$/.exec(p))) { const t = data.teamIds[m[1]]; return t ? json({ slug: t.split("/")[1], organization: { login: t.split("/")[0] } }) : nf(); }
      if ((m = /^\/orgs\/([^/]+)\/teams\/([^/]+)\/members$/.exec(p))) { const t = data.teams[`${m[1]}/${m[2]}`]; return t ? json(page(t.map((login) => ({ login })), q)) : nf(); } unknown.push(`${method} ${p}`); return nf(); }
    const repo = `${m[1]}/${m[2]}`, rest = m[3] ?? "";
    if (method === "GET" && rest === "") return json({ full_name: repo, default_branch: data.defaultBranch[repo] ?? "main" });
    if (method === "GET" && rest === "/pulls") { const list = page(data.prs.filter((x) => x.repo === repo && (x.state ?? "open") === (q.get("state") ?? "open")).map(pullJson), q);
      // hugeClosed: closed pull requests with long bodies, so a page of more than 5 passes the 1 MB Studio reads
      return json(knobs.hugeClosed && q.get("state") === "closed" && Number(q.get("per_page")) > 5 ? list.map((p) => ({ ...p, body: `${p.body}${"x".repeat(Math.ceil(1_100_000 / list.length))}` })) : list); }
    let k: RegExpExecArray | null;
    if ((k = /^\/pulls\/(\d+)$/.exec(rest))) { const pr = data.find(repo, Number(k[1])); if (!pr) return nf();
      if (method === "PATCH") { if (typeof body?.body === "string") pr.body = knobs.tamper ? `${body.body}\nedited meanwhile` : knobs.normalizeOnPatch ? body.body.replace(/\r\n/g, "\n").split("\n").map((l: string) => l.trimEnd()).join("\n") : body.body; return json(pullJson(pr)); }
      if (method === "GET") { if (knobs.slowPull?.path === p) await new Promise((r) => setTimeout(r, knobs.slowPull!.ms)); return json(pullJson(pr)); } }
    if (method !== "GET") { unknown.push(`${method} ${p}`); return json({ message: "Not Found" }, 404); }
    if ((k = /^\/pulls\/(\d+)\/(reviews|commits|files|comments)$/.exec(rest))) { const pr = data.find(repo, Number(k[1])); if (!pr) return nf();
      if (k[2] === "reviews" && knobs.reviewsFail === pr.number) return json({ message: "Server Error" }, 500);
      if (k[2] === "reviews") return json(page((pr.reviews ?? []).map((r, i) => ({ id: i + 1, user: { login: r.user }, state: r.state, commit_id: r.commit, submitted_at: r.at, body: (r as any).body ?? "", html_url: `https://github.com/${repo}/pull/${pr.number}#pullrequestreview-${i + 1}` })), q));
      if (k[2] === "comments") return json(page(((pr as any).inline ?? []).map((c: any, i: number) => ({ id: i + 1, user: { login: c.user }, body: c.body, pull_request_review_id: c.review, path: c.path, line: c.line })), q));
      if (k[2] === "commits") return json(page(pr.commits.map((c: any) => ({ sha: c.sha, commit: { committer: { date: c.at } }, author: { login: c.login }, committer: { login: c.committer ?? c.login } })), q));
      return json(page((pr.files ?? []).map((filename) => ({ filename, status: "modified", ...(pr.patches?.[filename] ? { patch: pr.patches[filename] } : {}) })), q)); }
    if ((k = /^\/issues\/(\d+)\/(comments|timeline)$/.exec(rest))) { const pr = data.find(repo, Number(k[1])); if (!pr) return nf();
      if (k[2] === "comments") return json(page((pr.comments ?? []).map((c, i) => ({ id: i + 1, user: { login: c.user }, body: c.body, created_at: c.at, html_url: `https://github.com/${repo}/pull/${pr.number}#issuecomment-${i + 1}` })), q));
      return json(page(pr.timeline ?? [], q)); }
    if ((k = /^\/issues\/(\d+)$/.exec(rest))) { const i = data.issues[`${repo}#${k[1]}`]; return i ? json({ number: Number(k[1]), ...i }) : nf(); }
    if ((k = /^\/commits\/([0-9a-f]{40})\/check-runs$/.exec(rest))) { const pr = data.prs.find((x) => data.head(x) === k![1]);
      return json({ total_count: pr?.checks?.length ?? 0, check_runs: (pr?.checks ?? []).map((c, i) => ({ id: i + 1, name: c.name, status: "completed", conclusion: c.conclusion, completed_at: c.at, html_url: `https://github.com/${repo}/runs/${i + 1}` })) }); }
    if ((k = /^\/rules\/branches\/(.+)$/.exec(rest))) { const r = data.rules[repo]; return r ? json(r.rulesets) : nf(); }
    if ((k = /^\/branches\/(.+)\/protection$/.exec(rest))) { const r = data.rules[repo]; return r ? json(r.protection.body, r.protection.status) : nf(); }
    if (rest === "/codeowners/errors") return json({ errors: data.rules[repo]?.codeownersErrors ?? [] });
    if ((k = /^\/contents\/(.+)$/.exec(rest))) { const path = decodeURIComponent(k[1]);
      if (path.endsWith("CODEOWNERS") && knobs.codeownersFail) return json({ message: "Server Error" }, 500);
      if (knobs.contentsFail && `${repo}/${path}` === knobs.contentsFail) return json({ message: "Bad Gateway" }, 502);
      const text = path.endsWith("CODEOWNERS") ? (path === ".github/CODEOWNERS" ? data.rules[repo]?.codeowners : undefined) : data.files[`${repo}/${path}`];
      return text == null ? nf() : json({ type: "file", encoding: "base64", size: text.length, content: Buffer.from(text).toString("base64") }); }
    // a branch's newest commit (GET /commits?sha=<branch>): one per repository holding files
    // GET /commits?sha=<hex>: that commit when the repository has it (its pull requests' commits and merges, its tags,
    // `commits`), else 404 as GitHub answers "No commit found for SHA"
    // the commits that touched a path (GET /commits?path=), newest first, and one commit with its files (GET /commits/<sha>)
    if (rest === "/commits" && q.get("path")) return json(page(data.cfgCommits.filter((c) => c.repo === repo && c.files.some((f) => f.filename === q.get("path"))).map((c) => ({ sha: c.sha })), q));
    if ((k = /^\/commits\/([0-9a-f]{40})$/.exec(rest))) { const c = data.cfgCommits.find((x) => x.repo === repo && x.sha === k![1]); return c ? json({ sha: c.sha, files: c.files }) : nf(); }
    if (rest === "/commits" && /^[0-9a-f]{7,40}$/.test(q.get("sha") ?? "")) { const want = q.get("sha")!;
      const known = knownCommits(repo);
      const hit = known.find((c) => c.startsWith(want)); return hit ? json([{ sha: hit }]) : json({ message: `No commit found for SHA: ${want}` }, 404); }
    if (rest === "/commits" && q.get("sha")) return Object.keys(data.files).some((f) => f.startsWith(`${repo}/`)) ? json([{ sha: sha(`${repo}-head`) }]) : nf();
    // a repository's file tree at that commit: recursive, every file of `files` under it (treeTruncated: GitHub's
    // truncated flag; treeTooBig: an answer over the 1 MB Studio reads); or one folder (the commit is the root)
    if ((k = /^\/git\/trees\/([0-9a-f]{40})$/.exec(rest))) { const pre = `${repo}/`, paths = Object.keys(data.files).filter((f) => f.startsWith(pre)).map((f) => f.slice(pre.length));
      if (!paths.length) return nf();
      const dirSha = (d: string) => sha(`${repo}:dir:${d}`), dirs = new Set(paths.flatMap((f) => f.split("/").slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join("/"))));
      const at = k[1] === sha(`${repo}-head`) || knownCommits(repo).includes(k[1]) ? "" : [...dirs].find((d) => dirSha(d) === k![1]); if (at === undefined) return nf();
      // recursive: the files under that folder, relative to it (treeTooBig pads only the whole repository's answer)
      if (q.get("recursive") === "1") { const under = paths.filter((f) => !at || f.startsWith(`${at}/`)).map((f) => at ? f.slice(at.length + 1) : f);
        return json({ sha: k[1], truncated: knobs.treeTruncated, tree: under.map((f) => ({ path: f, type: "blob", size: data.files[pre + (at ? `${at}/` : "") + f].length })), ...(knobs.treeTooBig && !at ? { padding: "x".repeat(1_100_000) } : {}) }); }
      const kids = new Map<string, any>();
      for (const f of paths) { if (at && !f.startsWith(`${at}/`)) continue; const rel = at ? f.slice(at.length + 1) : f, name = rel.split("/")[0], full = at ? `${at}/${name}` : name;
        kids.set(name, rel.includes("/") ? { path: name, type: "tree", sha: dirSha(full) } : { path: name, type: "blob", size: data.files[pre + f].length }); }
      return json({ sha: k[1], truncated: false, tree: [...kids.values()] }); }
    if (rest === "/tags") return json((data.tags[repo] ?? []).map((t) => ({ name: t.name, commit: { sha: t.sha } })));
    if ((k = /^\/commits\/([0-9a-f]{40})\/status$/.exec(rest))) return json({ state: data.redCi.includes(k[1]) ? "failure" : "success", total_count: 1 });
    if (rest === "/environments") return json({ environments: (data.envs[repo] ?? []).map((name) => ({ name })) });
    if (rest === "/deployments") { const list = data.deployments.filter((d) => d.repo === repo && (!q.get("environment") || d.environment === q.get("environment")) && (!q.get("ref") || d.ref === q.get("ref"))).reverse();
      return json(list.map((d) => ({ id: d.id, sha: d.sha, ref: d.ref, environment: d.environment }))); }
    if ((k = /^\/deployments\/(\d+)\/statuses$/.exec(rest))) { const d = data.deployments.find((x) => x.id === Number(k![1])); return d ? json([{ state: d.state }]) : nf(); }
    if ((k = /^\/compare\/([0-9a-f]{7,40})\.\.\.([0-9a-f]{7,40})$/.exec(rest))) { const [a, b] = [k[1], k[2]];
      const full = (s: string) => data.prs.map(data.head).find((h) => h.startsWith(s)) ?? Object.keys(data.contains).find((h) => h.startsWith(s)) ?? s;
      const A = full(a), B = full(b), status = A === B ? "identical" : (data.contains[B] ?? []).includes(A) ? "ahead" : "diverged";
      // as GitHub: the first page carries the changed files (up to 300 patches, over 1 MB between distant commits), a
      // later page only the commits; the status is on every page
      return json(q.get("page") === "2" ? { status, files: [] } : { status, files: Array.from({ length: 300 }, (_, i) => ({ filename: `f${i}.go`, patch: "+".repeat(4000) })) }); }
    unknown.push(`${method} ${p}`); return nf();
  }
  return { knobs, get notModified() { return notModified; }, origin: `http://127.0.0.1:${server.port}`, calls, unknown, data, setRateLimited: (v: boolean) => { rateLimited = v; }, stop: () => server.stop(true) };
}

/** The settings the suites use: every detector and source named here is invented. */
export const fixtureSettings = {
  which: { mine: true, assigned: true, reviewRequested: false },
  evidence: { accounts: ["qa-lin"], checks: [], labels: [] },
  requiredReviewers: ["review-bot"],
  environments: [
    { name: "dev", production: false, repos: [], detect: { kind: "deployment", environment: "dev" } },
    { name: "qa", production: false, repos: [], detect: { kind: "check", name: "deploy/qa" } },
    { name: "staging", production: false, repos: [], detect: { kind: "branch", branch: "staging" } },
    { name: "prod", production: true, repos: [], detect: { kind: "file", repository: "northwind/infra", path: "deploy/prod.yaml", template: "image: registry.example/checkout:{tag}" } },
  ],
  groups: ["A", "B"], shortForm: false, messageLang: null,
};

/** A GitOps/config repository (northwind/deploy-config, invented) for Find environments automatically: per-service
 *  overlays per environment, a kustomize newTag, two manifests naming web-app in staging (a pick), a Helm values tag that
 *  ends in no commit and a look-alike image (ledger-tools) for ledger, a base manifest under no environment, a README.
 *  Its production tag for checkout-api ends in #18's head, which contains #23's merge commit. */
export function addDeployConfig(D: ReturnType<typeof fixtureData>, cfg = "northwind/deploy-config") {
  const ca = "northwind/checkout-api", t18 = D.head(D.find(ca, 18)!).slice(0, 12), wa = D.head(D.find("northwind/web-app", 30)!);
  Object.assign(D.files, {
    [`${cfg}/apps/checkout-api/base/deployment.yaml`]: `spec:\n  template:\n    spec:\n      containers:\n        - image: registry.example/checkout-api:latest\n`,
    [`${cfg}/apps/checkout-api/overlays/prod/deployment.yaml`]: `spec:\n  template:\n    spec:\n      containers:\n        - name: app\n          image: registry.example/checkout-api:v1.4.0-${t18}\n`,
    [`${cfg}/apps/checkout-api/overlays/staging/deployment.yaml`]: `containers:\n  - image: registry.example/checkout-api:main-${sha("stg").slice(0, 7)}\n`,
    [`${cfg}/apps/web-app/overlays/production/kustomization.yaml`]: `resources:\n  - ../../base\nimages:\n  - name: registry.example/web-app\n    newTag: "${wa}"\n`,
    [`${cfg}/apps/web-app/overlays/stg/deployment.yaml`]: `image: registry.example/web-app:${sha("w1").slice(0, 9)}\n`,
    [`${cfg}/legacy/stg/web-app.yaml`]: `image: registry.example/web-app:${sha("w2").slice(0, 9)}\n`,
    [`${cfg}/apps/ledger/overlays/prod/values.yaml`]: `image:\n  repository: registry.example/ledger\n  tag: 1.2.0\n`,
    [`${cfg}/apps/ledger-tools/overlays/prod/deployment.yaml`]: `image: registry.example/ledger-tools:${sha("lt").slice(0, 10)}\n`,
    [`${cfg}/README.md`]: "# deploy config\n",
  });
  D.userRepos.push(cfg, ca, "northwind/notes", "northwind/cluster-ops");
  return cfg;
}

/**
 * A config repository laid out as real GitOps repositories often are (every name invented): one top-level folder
 * (deploy/) holding <service>/overlays/<prefix>-<environment>/flux-patch.yaml, service and image names that are not the
 * repositories' names, one repository deployed as three services, and every tag shape: version-sha, branch-sha, a bare
 * sha and version-only. Who builds what is told by commits, git tags and CI configs (Drone, GitHub Actions), as GitHub
 * would; a sidecar image nobody watched builds; and one image two kinds of proof disagree about.
 *   northwind/shop-monorepo  → go-shop (storefront, checkout-server, profile-service), proven by the commit in its tag;
 *                              storefront on a newer tag than the other two (one service rolled out)
 *   northwind/shop-router    → shop-aggregator, proven by its GitHub Actions build-push tags
 *   northwind/weather-api         → weatherd, version-only 2.4.1, proven by its git tag v2.4.1 and its Drone config
 *   northwind/orders         → orders-server (tag v3.0.0-<sha>), proven by the commit
 *   northwind/orders-notifier → orders-notifier (a bare sha tag, under gke-production; also k8s-staging and k8s-development)
 *   shared-worker: shop-router's CI publishes it, but the commit in its tag is in orders: a pick
 */
export function addRealLayout(D: ReturnType<typeof fixtureData>, cfg = "northwind/cluster-deploy") {
  const c = (n: string) => sha(n), R = "registry.example/acme", fp = (img: string, tag: string) => `apiVersion: apps/v1\nkind: Deployment\nspec:\n  template:\n    spec:\n      containers:\n        - name: app\n          image: ${R}/${img}:${tag}\n        - name: cache\n          image: redis:7.2\n`;
  const mono = [c("mono-1"), c("mono-0")], router = c("router-1"), orders = c("orders-1"), relay = [c("notify-p"), c("notify-s"), c("notify-d")], shared = c("shared-1");
  Object.assign(D.commits, { "northwind/shop-monorepo": mono, "northwind/shop-router": [router], "northwind/orders": [orders, shared], "northwind/orders-notifier": relay });
  D.tags["northwind/weather-api"] = [{ name: "v2.4.1", sha: c("weather-v2.4.1") }, { name: "v2.4.0", sha: c("weather-v2.4.0") }, { name: "v1.7.0", sha: c("weather-v1.7.0") }];
  // a version number other repositories happen to have too: no proof on its own
  D.tags["northwind/orders"] = [{ name: "2.4.1", sha: c("orders-2.4.1") }];
  const ov = (svc: string, env: string, file = "flux-patch.yaml") => `${cfg}/deploy/${svc}/overlays/${env}/${file}`;
  Object.assign(D.files, {
    // a second line naming the same image (a migration init container): Studio reads the first, this one is left out
    [ov("storefront", "cluster-prod")]: fp("go-shop", `0.9.12-${mono[0].slice(0, 7)}`) + `      initContainers:\n        - name: migrate\n          image: ${R}/go-shop:migrate-latest\n`,
    // a release rolled out one service: storefront runs the newest tag, checkout-server and profile-service an older one
    [ov("checkout-server", "cluster-prod")]: fp("go-shop", `0.9.11-${mono[1].slice(0, 7)}`),
    [ov("profile-service", "cluster-prod")]: fp("go-shop", `0.9.11-${mono[1].slice(0, 7)}`),
    [ov("aggregator", "cluster-prod")]: fp("shop-aggregator", `main-${router.slice(0, 8)}`),
    [ov("weatherd", "cluster-prod")]: fp("weatherd", "2.4.1"),
    // an image named like orders-notifier that nobody watched builds, on a version number only weather-api tags (whose CI publishes weatherd)
    [ov("notifier-admin", "cluster-prod")]: fp("notifier-admin", "1.7.0"),
    [ov("orders-server", "cluster-prod")]: fp("orders-server", `v3.0.0-${orders.slice(0, 7)}`),
    [ov("orders-notifier", "gke-production")]: fp("orders-notifier", relay[0].slice(0, 8)),
    [ov("orders-notifier", "k8s-staging")]: fp("orders-notifier", relay[1].slice(0, 8)),
    [ov("orders-notifier", "k8s-development")]: fp("orders-notifier", relay[2].slice(0, 12)),
    [ov("orders-notifier", "gke-production", "kustomization.yaml")]: "resources:\n  - ../../base\npatches:\n  - path: flux-patch.yaml\n",
    [ov("worker", "k8s-staging")]: fp("shared-worker", `2.1.0-${shared.slice(0, 7)}`),
    [`${cfg}/deploy/storefront/base/deployment.yaml`]: fp("go-shop", "latest"),
    [`${cfg}/clusters/gke-production/flux-system/gotk-sync.yaml`]: "kind: Kustomization\n",
    [`${cfg}/README.md`]: "# deploy\n",
    // the repositories' build configs
    ["northwind/shop-router/.github/workflows/build.yml"]: "jobs:\n  build:\n    steps:\n      - uses: docker/build-push-action@v5\n        with:\n          push: true\n          tags: ${{ env.REGISTRY }}/acme/shop-aggregator:${{ github.sha }}\n      - run: docker build -t registry.example/acme/shared-worker:${GITHUB_SHA} worker && docker push registry.example/acme/shared-worker:${GITHUB_SHA}\n",
    ["northwind/weather-api/.drone.yml"]: "kind: pipeline\nsteps:\n- name: publish\n  image: plugins/docker\n  settings:\n    registry: registry.example\n    repo: registry.example/acme/weatherd\n    tags:\n      - ${DRONE_TAG}\n",
    ["northwind/weather-api/Dockerfile"]: "FROM alpine\nLABEL org.opencontainers.image.title=\"weatherd\"\n",
  });
  // many more files elsewhere: the whole repository's tree is over what GitHub lists at once (with treeTooBig)
  for (let i = 0; i < 40; i++) D.files[`${cfg}/infra-${i % 8}/component-${i}/values.yaml`] = `replicas: ${i}\n`;
  return { cfg, mono, router, orders, relay, shared, repos: ["northwind/shop-monorepo", "northwind/shop-router", "northwind/weather-api", "northwind/orders", "northwind/orders-notifier"] };
}

/**
 * One repository whose image runs as six services in production (every name invented): acme/router, deployed by the
 * config repository acme/deploy as apps/router/<service>/overlays/prod/deployment.yaml.
 *   writer    node dist/bin/writer.js: imports the model module and the constant list of excluded items, fills shared data
 *   reader    node + args dist/bin/reader.js: reads that data
 *   scheduler-a  node dist/bin/scheduler.js, SCHEDULER_MODULE=a; scheduler-b the same with SCHEDULER_MODULE=b (bin/scheduler.ts imports
 *             both scheduler modules and picks one by the variable; only scheduler-a uses the model module)
 *   janitor   node dist/bin/janitor.js: imports only a logger (no changed code reachable)
 *   migrator  no command (the image's own entry point); exporter  python -m exporter (Python: not analysed)
 * #41 changed the constant list and the model module; release 1.5.0 (tag carrying #41) moved reader and scheduler-a only.
 * #42 changed the list again; the open deploy pull request acme/deploy#12 moves reader and scheduler-a to 1.6.0 (carrying
 * #41 and #42) and leaves the others. The config history: writer moved 14 times, always with reader, 3 times with
 * scheduler-a; scheduler-b moved 5 times, always with scheduler-a.
 */
export function addMissedLayout(D: ReturnType<typeof fixtureData>) {
  const app = "acme/router", cfg = "acme/deploy", img = "registry.example/acme/router";
  const p41 = D.more(app, 41, "Exclude the retired items", ME, { merged: true }), p42 = D.more(app, 42, "Exclude one more item", ME, { merged: true });
  const old = sha("router-1.4.0"), v15 = sha("router-1.5.0"), v16 = sha("router-1.6.0");
  D.commits[app] = [old, v15, v16];
  D.contains[v15] = [D.merge(p41)]; D.contains[v16] = [D.merge(p41), D.merge(p42)];
  const tag = (s: string, v: string) => `${v}-${s.slice(0, 7)}`;
  p41.files = ["src/items.ts", "src/model.ts", "README.md"];
  p41.patches = { "src/items.ts": '@@ -1,4 +1,5 @@\n // items the store never holds\n export const EXCLUDED_ITEMS = [\n   "i2",\n+  "i3",\n ];',
    "src/model.ts": "@@ -1,4 +1,4 @@\n export function modelFor(id: string) {\n   const k = id.length;\n-  return { parts: () => [k], value: () => k };\n+  return { parts: () => [k, k * 2], value: () => k * 1.5 };\n }",
    "README.md": "@@ -1 +1,2 @@\n # router\n+Item i3 is retired." };
  p42.files = ["src/items.ts"];
  p42.patches = { "src/items.ts": '@@ -2,5 +2,6 @@\n export const EXCLUDED_ITEMS = [\n   "i2",\n   "i3",\n+  "i4",\n ];' };
  Object.assign(D.files, {
    [`${app}/package.json`]: '{ "name": "router", "scripts": { "build": "tsc" } }\n',
    [`${app}/README.md`]: "# router\nItem i3 is retired.\n",
    [`${app}/bin/writer.ts`]: 'import { modelFor } from "../src/model";\nimport { EXCLUDED_ITEMS } from "../src/items";\nimport { writeStore } from "../src/store";\n\nconst items = ["i1", "i2", "i3", "i4"];\nasync function main() {\n  for (const id of items) {\n    if (EXCLUDED_ITEMS.includes(id)) continue;\n    await writeStore(id, modelFor(id).parts());\n  }\n}\nvoid main();\n',
    [`${app}/bin/reader.ts`]: 'import { readStore } from "../src/store";\n\nvoid readStore("i1");\n',
    [`${app}/bin/scheduler.ts`]: 'import { computeA } from "../src/scheduler-a";\nimport { computeB } from "../src/scheduler-b";\n\nconst compute = process.env.SCHEDULER_MODULE === "b" ? computeB : computeA;\nconsole.log(compute("i1"));\n',
    [`${app}/bin/janitor.ts`]: 'import { log } from "../src/log";\n\nlog("sweep");\n',
    [`${app}/src/scheduler-a.ts`]: 'import { modelFor } from "./model";\n\nexport const computeA = (id: string) => modelFor(id).value();\n',
    [`${app}/src/scheduler-b.ts`]: 'import { flatValue } from "./flat";\n\nexport const computeB = (id: string) => flatValue(id);\n',
    [`${app}/src/flat.ts`]: "export const flatValue = (id: string) => id.length;\n",
    [`${app}/src/model.ts`]: "export function modelFor(id: string) {\n  const k = id.length;\n  return { parts: () => [k, k * 2], value: () => k * 1.5 };\n}\n",
    [`${app}/src/items.ts`]: '// items the store never holds\nexport const EXCLUDED_ITEMS = [\n  "i2",\n  "i3",\n  "i4",\n];\n',
    [`${app}/src/store.ts`]: "export async function writeStore(id: string, v: number[]) { void id; void v; }\nexport async function readStore(id: string) { return id; }\n",
    [`${app}/src/log.ts`]: "export const log = (s: string) => console.log(s);\n",
  });
  const path = (svc: string) => `apps/router/${svc}/overlays/prod/deployment.yaml`;
  const manifest = (svc: string, t: string, run: string, env: [string, string][] = []) => `apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: ${svc}\nspec:\n  template:\n    spec:\n      containers:\n        - name: ${svc}\n          image: ${img}:${t}\n${run}${env.length ? `          env:\n${env.map(([n, v]) => `            - name: ${n}\n              value: "${v}"\n`).join("")}` : ""}`;
  const node = (file: string) => `          command: ["node", "dist/bin/${file}.js"]\n`;
  const runs: Record<string, [string, [string, string][]]> = {
    writer: [node("writer"), [["LOG_LEVEL", "info"]]],
    reader: ['          command:\n            - node\n          args:\n            - dist/bin/reader.js\n', []],
    "scheduler-a": [node("scheduler"), [["SCHEDULER_MODULE", "a"]]],
    "scheduler-b": [node("scheduler"), [["SCHEDULER_MODULE", "b"]]],
    janitor: [node("janitor"), []],
    migrator: ["", []],
    exporter: ['          command: ["python", "-m", "exporter"]\n', []],
  };
  const services = Object.keys(runs), released = ["reader", "scheduler-a"];
  for (const svc of services) D.files[`${cfg}/${path(svc)}`] = manifest(svc, released.includes(svc) ? tag(v15, "1.5.0") : tag(old, "1.4.0"), ...runs[svc]);
  const bump = (svc: string, from: string, to: string) => ({ filename: path(svc), patch: `@@ -10,1 +10,1 @@\n-          image: ${img}:${from}\n+          image: ${img}:${to}` });
  // the config history, newest first: 14 releases of writer (all with reader, the first 3 also with scheduler-a), and 5 of
  // scheduler-b (all with scheduler-a)
  D.cfgCommits.push({ repo: cfg, sha: sha("cfg-release-1.5.0"), files: released.map((s) => bump(s, tag(old, "1.4.0"), tag(v15, "1.5.0"))) });
  for (let i = 0; i < 14; i++) D.cfgCommits.push({ repo: cfg, sha: sha(`cfg-w${i}`), files: ["writer", "reader", ...(i < 3 ? ["scheduler-a"] : [])].map((s) => bump(s, `1.3.${i}-0000000`, `1.3.${i + 1}-0000000`)) });
  for (let i = 0; i < 5; i++) D.cfgCommits.push({ repo: cfg, sha: sha(`cfg-pb${i}`), files: ["scheduler-a", "scheduler-b"].map((s) => bump(s, `1.2.${i}-0000000`, `1.2.${i + 1}-0000000`)) });
  // a manifest-only commit that moved no tag (a resource limit): not a release
  D.cfgCommits.push({ repo: cfg, sha: sha("cfg-limits"), files: [{ filename: path("writer"), patch: "@@ -12,1 +12,1 @@\n-          memory: 256Mi\n+          memory: 512Mi" }] });
  // the deploy pull request in review: reader and scheduler-a to 1.6.0, nothing else
  const deployPr = D.more(cfg, 12, "Release router 1.6.0", "rel-ray");
  deployPr.files = released.map(path); deployPr.patches = Object.fromEntries(released.map((s) => [path(s), bump(s, tag(v15, "1.5.0"), tag(v16, "1.6.0")).patch]));
  const settings = { which: { mine: true, assigned: true, reviewRequested: false }, evidence: { accounts: [], checks: [], labels: [] }, requiredReviewers: [], groups: [], shortForm: false, messageLang: null,
    environments: [{ name: "production", production: true, repos: [], each: [{ repo: app, detect: { kind: "files", files: services.map((s) => ({ repository: cfg, path: path(s), template: `image: ${img}:{tag}` })) } }] }] };
  return { app, cfg, img, p41, p42, deployPr, old, v15, v16, tag, path, services, settings, id41: `${app}#41`, id42: `${app}#42`, manifestOf: (svc: string) => `${cfg}/${path(svc)}` };
}
