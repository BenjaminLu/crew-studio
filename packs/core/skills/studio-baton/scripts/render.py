#!/usr/bin/env python3
"""Turn a packet spec into the single self-contained HTML file.

The spec is written by the skill; this script does the assembly so the page is
byte-identical in structure every time. Nothing here interprets the repo — see
extract.py for that.

Usage: render.py packet.json [-o out.html]
"""
import argparse, base64, html, json, re, sys
from pathlib import Path

TEMPLATE = Path(__file__).resolve().parent.parent / "templates" / "packet.html"

FONTS = TEMPLATE.parent / "fonts"

REFUSAL_MARKERS = ("say you do not know", "say you don't know", "說不知道", "说不知道")


def derive_hans(node, cc, filled, missing, path="$"):
    """Fill a missing `hans` from `hant` via OpenCC (tw2sp: Taiwan Traditional
    → Simplified, phrase-level, so 資訊→信息 not 资讯).

    Only i18n dicts in the spec are touched — an explicit `hans` always wins,
    and diagram SVG stays the author's job (`data-hans` is checked by
    snapshot.py, not rewritten here). Without OpenCC installed a missing
    `hans` is an error, never a silent copy of the Traditional text: a
    Simplified reader served 繁體 would be a quality failure this script
    exists to prevent.
    """
    if isinstance(node, dict):
        if isinstance(node.get("hant"), str) and not node.get("hans"):
            if cc:
                node["hans"] = cc.convert(node["hant"])
                filled.append(path)
            else:
                missing.append(path)
        for k, v in node.items():
            derive_hans(v, cc, filled, missing, f"{path}.{k}")
    elif isinstance(node, list):
        for i, v in enumerate(node):
            derive_hans(v, cc, filled, missing, f"{path}[{i}]")


def embed_json(spec):
    """The packet as JSON inside <script type="application/json">.

    Every "<" becomes \\u003c, which JSON reads back as the same character, so
    no tag, "</script" in any case, or "<!--" that would put the script parser
    in its escaped state can appear in the element at all.
    """
    return json.dumps(spec, ensure_ascii=False).replace("<", "\\u003c")


def embed_text(ctx):
    """The context, verbatim text inside <script type="text/markdown">.

    Plain text cannot be re-encoded losslessly, so only the two sequences the
    HTML script parser reacts to are broken, case-insensitively: "</script"
    (ends the element) and "<!--" (enters the escaped state, where a later
    "<script" swallows the rest of the page). Both become "<\\…"; the page
    removes that backslash when it reads the context back.
    """
    return re.sub(r"<(?=/script|!--)", r"<\\", ctx, flags=re.I)


def embed_fonts():
    """Geist and Geist Mono as data URLs (SIL OFL 1.1, templates/fonts/OFL.txt).

    Embedded so the page looks the same offline and on a machine without them.
    A missing file is not an error: the CSS falls back to the system font.
    """
    css = ["/* Geist, Geist Mono: Copyright The Geist Project Authors, SIL Open Font License 1.1 */"]
    for family, name in (("Geist", "Geist-Variable"), ("Geist Mono", "GeistMono-Variable")):
        f = FONTS / f"{name}.woff2"
        if f.is_file():
            css.append(f"@font-face{{font-family:'{family}';font-weight:100 900;font-display:swap;src:url(data:font/woff2;base64,"
                       + base64.b64encode(f.read_bytes()).decode() + ") format('woff2')}")
    return "\n".join(css)


def check(spec, ctx):
    """Refuse to build a packet that would mislead its reader.

    Both failures below are silent at read time — the page looks fine and the
    answers sound fine — so they have to be caught here or not at all.
    """
    problems = []
    if not any(m in ctx.lower() for m in REFUSAL_MARKERS):
        problems.append(
            "context is missing its refusal declaration; without it a receiving "
            "agent will fill gaps by inference instead of saying it does not know")
    for sec in spec.get("sections", []):
        if sec.get("kind") not in ("figure", "architecture"):
            continue
        for edge in sec.get("edges", []):
            if not edge.get("evidence"):
                problems.append(
                    f"edge {edge.get('from')}->{edge.get('to')} has no evidence; "
                    "every line on a diagram must trace to real code")
    return problems


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("spec")
    ap.add_argument("-o", "--out")
    ap.add_argument("--force", action="store_true",
                    help="build despite integrity problems (do not ship it)")
    a = ap.parse_args()

    spec = json.loads(Path(a.spec).read_text())
    ctx = spec.pop("context", "")
    if isinstance(ctx, list):
        ctx = "\n".join(ctx)

    try:
        from opencc import OpenCC
        cc = OpenCC("tw2sp")
    except ImportError:
        cc = None
    filled, missing = [], []
    derive_hans(spec, cc, filled, missing)
    if filled:
        print(f"hans derived from hant via OpenCC tw2sp: {len(filled)} value(s)")

    problems = check(spec, ctx)
    if missing:
        problems.append(
            f"{len(missing)} i18n value(s) have hant but no hans and OpenCC is "
            "not installed — `pip install opencc`, or write hans explicitly "
            f"(first: {missing[0]})")
    if problems and not a.force:
        print("baton: refusing to build\n", file=sys.stderr)
        for p in problems:
            print(f"  - {p}", file=sys.stderr)
        return 1

    spec.setdefault("format_version", "0.1")
    spec.setdefault("layer", "L0")
    spec.setdefault("filename", "baton-packet")

    # Default beside the work, not in a temp directory: a packet is something
    # the author shares, and one written to /tmp is gone by the time they
    # think to send it.
    out = Path(a.out or f"{spec['filename']}.html")
    page = TEMPLATE.read_text()
    # Diagrams arrive as inline SVG from the diagram-design skill — static
    # markup, no runtime library. Theming and language switching are page
    # behaviour, so nothing is vendored in here.
    title = html.escape(
        spec.get("title", {}).get("en", "baton packet") if
        isinstance(spec.get("title"), dict) else str(spec.get("title", "baton packet")))
    # One pass over the placeholders, so a payload that happens to contain
    # "{{CONTEXT}}" is never filled in a second time.
    slots = {"TITLE": title, "DATA": embed_json(spec), "CONTEXT": embed_text(ctx)}
    page = page.replace("/*{{FONTS}}*/", embed_fonts(), 1)
    page = re.sub(r"\{\{(TITLE|DATA|CONTEXT)\}\}", lambda m: slots[m.group(1)], page)
    out.write_text(page)

    kb = len(page.encode()) / 1024
    print(f"{out.resolve()}  ({kb:.0f} KB, layer {spec['layer']})")
    if problems:
        print("built with --force despite:", *problems, sep="\n  - ", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
