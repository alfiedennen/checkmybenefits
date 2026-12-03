# Full coverage: what the audit found (rules frozen 3 December 2026)

3 December 2026. The catalogue holds 76 entries. Five research agents compared it
with official sources; their reports are in this folder. Their findings have not
been independently checked, except where noted.

| Report | Rows to add | Existing entries to fix |
|---|---|---|
| britain-wide-cash.md | 55 | listed as notes |
| health-housing-education.md (England and GB-wide non-cash) | 81 | 13 |
| scotland.md | 47 | 22 rows |
| wales.md | 38 | 14 |
| northern-ireland.md | 23 | 16 need NI variants, 14 to hide |

244 rows to add before removing overlaps (several schemes appear in two reports,
and some rows cover more than one scheme).

## The only reasons for leaving something out (agreed)

1. Closed to new claims, or closing before 1.1 ships. Includes the LGBT Financial
   Recognition Scheme (closes 12 December 2026; owner ruled one release) and the
   ECO4 energy scheme (closes 31 December 2026).
2. Announced but not open.
3. Nothing for a person to do or know: paid to schools or providers, or applied
   automatically at the till.
4. Status cannot be confirmed on an official or scheme-run page. Held, not dropped.

Everything else goes in, including Northern Ireland (the audit found no compelling
reason to leave it out). Consumer rights such as flight delay compensation stay,
shown apart from benefits.

## Build order

1. Fix the wrong information, including the nation errors.
2. Design the new questions and results page; the owner sees them before they are
   filled.
3. Add entries area by area, checking each against its official page.
4. Walk people from all four nations, independent review, the owner tries it, one
   deploy.

## Confirmed by running the release branch

A made-up Scottish user is offered PIP, Attendance Allowance and Child DLA (no new
claims in Scotland) and the England bus pass entry. A made-up Northern Ireland user
is offered Warm Home Discount and GB council tax reductions.

## What full coverage needs besides entries

- Questions that can screen the new entries (care needs, National Insurance record,
  study, military service, home ownership and repairs, homelessness, debt)
- A results page that stays usable with several times as many entries
- Dated entries that expire by themselves
- Rate and status checks that cover the larger catalogue
- Personas for each nation, including Northern Ireland
